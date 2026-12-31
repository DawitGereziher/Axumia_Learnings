import { HttpException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { OrganisationsService } from '../organisations/organisations.service';
import { randomToken, sha256 } from './oidc';
import {
  SCIM_LIST,
  applyPatch,
  parseFilter,
  readUser,
  scimError,
  toScimUser,
  type UserInput,
} from './scim';

export class ScimHttpError extends HttpException {
  constructor(status: number, detail: string, scimType?: string) {
    super(scimError(status, detail, scimType), status);
    this.message = detail;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * SCIM 2.0 Users for an organisation's directory (Entra ID, Okta, Google). New people get an
 * account and join; a person who already has an Axumia account gets an invite instead and shows
 * as inactive until they accept, because joining lets the organisation see their progress.
 * Switching someone off or deleting them removes them from the organisation, never their account.
 */
@Injectable()
export class ScimService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly orgs: OrganisationsService,
  ) {}

  private get base() {
    return (
      (
        this.config.get<string>('API_PUBLIC_URL') ||
        `http://localhost:${this.config.get<string>('PORT') || 3000}`
      ).replace(/\/+$/, '') + '/api'
    );
  }

  // ── Tokens (organisation owners) ───────────────────────────────────────────

  private async ownerOf(orgId: string, viewer: { id: string; role: string }) {
    if (viewer.role === 'admin') return;
    const m = await this.prisma.orgMember.findUnique({
      where: { org_id_user_id: { org_id: orgId, user_id: viewer.id } },
    });
    if (m?.role !== 'owner')
      throw new HttpException(
        'Only an owner of the organisation can do this.',
        403,
      );
  }

  async tokens(orgId: string, viewer: { id: string; role: string }) {
    await this.ownerOf(orgId, viewer);
    return this.prisma.orgScimToken.findMany({
      where: { org_id: orgId },
      orderBy: { created_at: 'desc' },
      select: {
        id: true,
        label: true,
        created_at: true,
        last_used_at: true,
        revoked_at: true,
      },
    });
  }

  async createToken(
    orgId: string,
    viewer: { id: string; role: string },
    label: string,
  ) {
    await this.ownerOf(orgId, viewer);
    const active = await this.prisma.orgScimToken.count({
      where: { org_id: orgId, revoked_at: null },
    });
    if (active >= 5)
      throw new HttpException('Revoke an old token first (5 at most).', 400);
    const token = `axscim_${randomToken(32)}`;
    const row = await this.prisma.orgScimToken.create({
      data: {
        org_id: orgId,
        token_hash: sha256(token),
        label,
        created_by: viewer.id,
      },
    });
    return { id: row.id, label, token, base_url: `${this.base}/scim/v2` };
  }

  async revokeToken(
    orgId: string,
    viewer: { id: string; role: string },
    tokenId: string,
  ) {
    await this.ownerOf(orgId, viewer);
    await this.prisma.orgScimToken.updateMany({
      where: { id: tokenId, org_id: orgId, revoked_at: null },
      data: { revoked_at: new Date() },
    });
    return { revoked: true };
  }

  /** The organisation a bearer token belongs to. */
  async authenticate(header: string | undefined): Promise<string> {
    const m = /^Bearer\s+(axscim_[A-Za-z0-9_-]{20,})$/.exec(header ?? '');
    if (!m) throw new ScimHttpError(401, 'A valid bearer token is required.');
    const row = await this.prisma.orgScimToken.findUnique({
      where: { token_hash: sha256(m[1]) },
      include: { org: { select: { status: true } } },
    });
    if (!row || row.revoked_at || row.org.status !== 'active') {
      throw new ScimHttpError(401, 'This token is not valid.');
    }
    if (!row.last_used_at || Date.now() - row.last_used_at.getTime() > 60_000) {
      await this.prisma.orgScimToken.update({
        where: { id: row.id },
        data: { last_used_at: new Date() },
      });
    }
    return row.org_id;
  }

  // ── Users ──────────────────────────────────────────────────────────────────

  private include = {
    user: { select: { first_name: true, last_name: true, email: true } },
  } as const;

  private async ownerViewer(orgId: string) {
    const owner = await this.prisma.orgMember.findFirst({
      where: { org_id: orgId, role: 'owner' },
      orderBy: { joined_at: 'asc' },
    });
    if (!owner)
      throw new ScimHttpError(409, 'The organisation has no owner in Axumia.');
    return { id: owner.user_id, role: 'student' };
  }

  /** People who were invited show as active once they have accepted. */
  private async refresh(orgId: string) {
    const pending = await this.prisma.orgScimUser.findMany({
      where: { org_id: orgId, state: 'pending' },
      select: { id: true, user_id: true },
    });
    if (!pending.length) return;
    const joined = await this.prisma.orgMember.findMany({
      where: { org_id: orgId, user_id: { in: pending.map((p) => p.user_id) } },
      select: { user_id: true },
    });
    const ids = new Set(joined.map((j) => j.user_id));
    const done = pending.filter((p) => ids.has(p.user_id)).map((p) => p.id);
    if (done.length) {
      await this.prisma.orgScimUser.updateMany({
        where: { id: { in: done } },
        data: { state: 'active' },
      });
    }
  }

  async list(
    orgId: string,
    q: { filter?: string; startIndex?: string; count?: string },
  ) {
    const f = parseFilter(q.filter);
    if (f === 'bad')
      throw new ScimHttpError(
        400,
        'Only userName eq and externalId eq filters are supported.',
        'invalidFilter',
      );
    await this.refresh(orgId);
    const start = Math.max(1, Number(q.startIndex) || 1);
    const count = Math.min(
      200,
      Math.max(0, q.count === undefined ? 100 : Number(q.count) || 0),
    );
    const where = {
      org_id: orgId,
      ...(f?.field === 'userName'
        ? { user_name: { equals: f.value, mode: 'insensitive' as const } }
        : {}),
      ...(f?.field === 'externalId' ? { external_id: f.value } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.orgScimUser.count({ where }),
      this.prisma.orgScimUser.findMany({
        where,
        include: this.include,
        orderBy: { created_at: 'asc' },
        skip: start - 1,
        take: count,
      }),
    ]);
    return {
      schemas: [SCIM_LIST],
      totalResults: total,
      startIndex: start,
      itemsPerPage: rows.length,
      Resources: rows.map((r) => toScimUser(r, this.base)),
    };
  }

  private async row(orgId: string, id: string) {
    const r = /^[0-9a-f-]{36}$/i.test(id)
      ? await this.prisma.orgScimUser.findFirst({
          where: { id, org_id: orgId },
          include: this.include,
        })
      : null;
    if (!r) throw new ScimHttpError(404, 'User not found.');
    return r;
  }

  async get(orgId: string, id: string) {
    await this.refresh(orgId);
    return toScimUser(await this.row(orgId, id), this.base);
  }

  async create(orgId: string, body: unknown) {
    const u = readUser(body);
    const email = (u.email || u.userName || '').toLowerCase();
    if (!u.userName || !EMAIL.test(email)) {
      throw new ScimHttpError(
        400,
        'userName and an email address are required.',
        'invalidValue',
      );
    }
    const dupe = await this.prisma.orgScimUser.findFirst({
      where: {
        org_id: orgId,
        OR: [
          { user_name: { equals: u.userName, mode: 'insensitive' } },
          ...(u.externalId ? [{ external_id: u.externalId }] : []),
        ],
      },
    });
    if (dupe)
      throw new ScimHttpError(
        409,
        'This user is already provisioned.',
        'uniqueness',
      );
    const org = await this.prisma.organisation.findUniqueOrThrow({
      where: { id: orgId },
    });
    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, role: true },
    });
    let userId: string;
    let state: 'active' | 'pending';
    let made = false;
    if (existing) {
      if (existing.role === 'admin')
        throw new ScimHttpError(
          409,
          'This address belongs to an Axumia staff account.',
          'uniqueness',
        );
      userId = existing.id;
      const member = await this.prisma.orgMember.findUnique({
        where: { org_id_user_id: { org_id: orgId, user_id: userId } },
      });
      if (member) state = 'active';
      else {
        // An invite tells them what the organisation will see; they join when they accept.
        await this.orgs
          .invite(orgId, await this.ownerViewer(orgId), [email], 'member')
          .catch((e: Error) => {
            throw new ScimHttpError(400, e.message);
          });
        state = 'pending';
      }
    } else {
      const members = await this.prisma.orgMember.count({
        where: { org_id: orgId },
      });
      if (members >= org.seat_limit)
        throw new ScimHttpError(400, 'No seats are free in this organisation.');
      userId = randomUUID();
      await this.prisma.$transaction([
        this.prisma.user.create({
          data: {
            id: userId,
            email,
            first_name: u.givenName || null,
            last_name: u.familyName || null,
            role: 'student',
            // The directory says this person exists; the address is confirmed when they first sign in.
            is_email_verified: false,
          },
        }),
        this.prisma.orgMember.create({
          data: { org_id: orgId, user_id: userId, role: 'member' },
        }),
      ]);
      state = 'active';
      made = true;
    }
    const row = await this.prisma.orgScimUser.create({
      data: {
        org_id: orgId,
        user_id: userId,
        user_name: u.userName,
        external_id: u.externalId ?? null,
        state,
        made_by_scim: made,
      },
      include: this.include,
    });
    if (u.active === false) return this.setActive(orgId, row.id, false);
    return toScimUser(row, this.base);
  }

  private async setActive(orgId: string, id: string, active: boolean) {
    const r = await this.row(orgId, id);
    if (!active && r.state !== 'inactive') {
      const m = await this.prisma.orgMember.findUnique({
        where: { org_id_user_id: { org_id: orgId, user_id: r.user_id } },
      });
      if (m?.role === 'owner')
        throw new ScimHttpError(
          400,
          'Owners are managed in Axumia, not by the directory.',
        );
      if (m)
        await this.orgs.removeMember(
          orgId,
          await this.ownerViewer(orgId),
          r.user_id,
        );
      await this.prisma.orgScimUser.update({
        where: { id: r.id },
        data: { state: 'inactive' },
      });
    } else if (active && r.state === 'inactive') {
      const user = await this.prisma.user.findUniqueOrThrow({
        where: { id: r.user_id },
        select: { email: true },
      });
      await this.orgs
        .invite(orgId, await this.ownerViewer(orgId), [user.email], 'member')
        .catch((e: Error) => {
          throw new ScimHttpError(400, e.message);
        });
      await this.prisma.orgScimUser.update({
        where: { id: r.id },
        data: { state: 'pending' },
      });
    }
    return this.get(orgId, id);
  }

  private async applyInput(orgId: string, id: string, u: UserInput) {
    const r = await this.row(orgId, id);
    await this.prisma.orgScimUser.update({
      where: { id: r.id },
      data: {
        ...(u.externalId !== undefined ? { external_id: u.externalId } : {}),
        ...(u.userName ? { user_name: u.userName } : {}),
      },
    });
    // Names change only on accounts the directory made; a person's own account keeps their own name.
    if (
      (u.givenName !== undefined || u.familyName !== undefined) &&
      r.made_by_scim
    ) {
      await this.prisma.user.update({
        where: { id: r.user_id },
        data: {
          ...(u.givenName !== undefined ? { first_name: u.givenName } : {}),
          ...(u.familyName !== undefined ? { last_name: u.familyName } : {}),
        },
      });
    }
    if (u.active !== undefined) return this.setActive(orgId, id, u.active);
    return this.get(orgId, id);
  }

  replace(orgId: string, id: string, body: unknown) {
    return this.applyInput(orgId, id, readUser(body));
  }

  patch(orgId: string, id: string, body: unknown) {
    const u = applyPatch(body);
    if (u === 'bad')
      throw new ScimHttpError(
        400,
        'Only replace and add of active, name and externalId are supported.',
        'invalidSyntax',
      );
    return this.applyInput(orgId, id, u);
  }

  async remove(orgId: string, id: string) {
    const r = await this.row(orgId, id);
    if (r.state !== 'inactive') await this.setActive(orgId, id, false);
    await this.prisma.orgScimUser.delete({ where: { id: r.id } });
  }
}
