import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { randomUUID, type JsonWebKey } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../identity/audit.service';
import { ExternalSessionBridge } from '../identity/external-session.bridge';
import {
  FieldCipher,
  resolveEncryptionKey,
} from '../common/crypto/field-cipher';
import { frontendUrl } from '../config/frontend-url';
import {
  authorizationUrl,
  discover,
  domainOf,
  normaliseDomain,
  randomToken,
  sha256,
  validIssuer,
  verifyIdToken,
  type Discovery,
  type FetchLike,
} from './oidc';

const STATE_MINUTES = 10;
const CODE_MINUTES = 2;

export class SsoError extends Error {
  constructor(
    readonly reason: string,
    message: string,
  ) {
    super(message);
  }
}

export interface ConnectionInput {
  issuer: string;
  client_id: string;
  client_secret?: string;
  email_domains: string[];
  auto_join?: boolean;
}

/**
 * Sign-in through an organisation's own identity provider (OpenID Connect, authorization code
 * with PKCE). Axumia staff set a connection up and check the organisation owns its email domains;
 * people on those domains can then sign in with their work or school account.
 */
@Injectable()
export class SsoService {
  private readonly logger = new Logger(SsoService.name);
  private readonly cipher: FieldCipher;
  private readonly jwksCache = new Map<
    string,
    { keys: JsonWebKey[]; at: number }
  >();
  /** Replaced in tests. */
  fetchFn: FetchLike = (url, init) =>
    fetch(url, {
      ...init,
      signal: AbortSignal.timeout(10_000),
    }) as unknown as ReturnType<FetchLike>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly bridge: ExternalSessionBridge,
  ) {
    this.cipher = new FieldCipher(
      resolveEncryptionKey({
        NODE_ENV: this.config.get<string>('NODE_ENV'),
        ENCRYPTION_KEY: this.config.get<string>('ENCRYPTION_KEY'),
      }),
      'sso-client-secret',
    );
  }

  private get production() {
    return this.config.get<string>('NODE_ENV') === 'production';
  }
  private get apiBase() {
    return (
      this.config.get<string>('API_PUBLIC_URL') ||
      `http://localhost:${this.config.get<string>('PORT') || 3000}`
    ).replace(/\/+$/, '');
  }
  private get webBase() {
    return frontendUrl(this.config.get<string>('FRONTEND_URL'));
  }
  get redirectUri() {
    return `${this.apiBase}/api/sso/callback`;
  }

  // ── Set-up (Axumia staff) ──────────────────────────────────────────────────

  private cleanDomains(list: string[]): string[] {
    const out = [...new Set(list.map(normaliseDomain))];
    if (!out.length || out.some((d) => d === null)) {
      throw new BadRequestException(
        'Give one or more email domains, like school.edu.et.',
      );
    }
    const shared = [
      'gmail.com',
      'yahoo.com',
      'outlook.com',
      'hotmail.com',
      'icloud.com',
      'proton.me',
      'live.com',
    ];
    if (out.some((d) => shared.includes(d!))) {
      throw new BadRequestException(
        'A shared email domain such as gmail.com cannot belong to one organisation.',
      );
    }
    return out as string[];
  }

  private view(c: {
    id: string;
    org_id: string;
    protocol: string;
    issuer: string;
    client_id: string;
    email_domains: string[];
    auto_join: boolean;
    status: string;
    updated_at: Date;
  }) {
    return {
      id: c.id,
      org_id: c.org_id,
      protocol: c.protocol,
      issuer: c.issuer,
      client_id: c.client_id,
      email_domains: c.email_domains,
      auto_join: c.auto_join,
      status: c.status,
      updated_at: c.updated_at,
      redirect_uri: this.redirectUri,
    };
  }

  async connection(orgId: string) {
    const c = await this.prisma.orgSsoConnection.findUnique({
      where: { org_id: orgId },
    });
    return c ? this.view(c) : null;
  }

  async saveConnection(orgId: string, dto: ConnectionInput) {
    const org = await this.prisma.organisation.findUnique({
      where: { id: orgId },
    });
    if (!org) throw new NotFoundException('Organisation not found');
    const issuer = dto.issuer.trim().replace(/\/+$/, '');
    if (!validIssuer(issuer, this.production)) {
      throw new BadRequestException('The issuer must be an https address.');
    }
    const domains = this.cleanDomains(dto.email_domains);
    const taken = await this.prisma.orgSsoConnection.findFirst({
      where: { org_id: { not: orgId }, email_domains: { hasSome: domains } },
      select: { id: true },
    });
    if (taken)
      throw new BadRequestException(
        'Another organisation already signs in with one of these domains.',
      );
    const existing = await this.prisma.orgSsoConnection.findUnique({
      where: { org_id: orgId },
    });
    if (!existing && !dto.client_secret)
      throw new BadRequestException('The client secret is needed.');
    const data = {
      issuer,
      client_id: dto.client_id.trim(),
      email_domains: domains,
      auto_join: dto.auto_join ?? true,
      ...(dto.client_secret
        ? { client_secret_enc: this.cipher.encrypt(dto.client_secret) }
        : {}),
    };
    const saved = existing
      ? await this.prisma.orgSsoConnection.update({
          where: { org_id: orgId },
          data,
        })
      : await this.prisma.orgSsoConnection.create({
          data: {
            ...data,
            org_id: orgId,
            client_secret_enc: data.client_secret_enc!,
          },
        });
    return this.view(saved);
  }

  /** Turns sign-in on after checking the provider answers, or off. */
  async setStatus(orgId: string, status: 'active' | 'disabled') {
    const c = await this.prisma.orgSsoConnection.findUnique({
      where: { org_id: orgId },
    });
    if (!c)
      throw new NotFoundException('This organisation has no sign-in set up.');
    if (status === 'active') {
      try {
        await discover(c.issuer, this.fetchFn);
      } catch (e) {
        throw new BadRequestException(
          `The identity provider did not answer as expected: ${(e as Error).message}.`,
        );
      }
    }
    return this.view(
      await this.prisma.orgSsoConnection.update({
        where: { org_id: orgId },
        data: { status },
      }),
    );
  }

  async removeConnection(orgId: string) {
    await this.prisma.orgSsoConnection.deleteMany({ where: { org_id: orgId } });
    return { removed: true };
  }

  // ── Sign-in ────────────────────────────────────────────────────────────────

  /** Which organisation signs this address in, if any (no sign-in is started). */
  async lookup(email: string) {
    const domain = domainOf(email);
    if (!domain) return { sso: false as const };
    const c = await this.prisma.orgSsoConnection.findFirst({
      where: { status: 'active', email_domains: { has: domain } },
      include: { org: { select: { name: true, status: true } } },
    });
    if (!c || c.org.status !== 'active') return { sso: false as const };
    return {
      sso: true as const,
      organisation: c.org.name,
      auto_join: c.auto_join,
    };
  }

  async start(email: string, now = new Date()) {
    const domain = domainOf(email);
    const c = domain
      ? await this.prisma.orgSsoConnection.findFirst({
          where: { status: 'active', email_domains: { has: domain } },
          include: { org: { select: { status: true } } },
        })
      : null;
    if (!c || c.org.status !== 'active') {
      throw new NotFoundException({
        code: 'SSO_NOT_SET_UP',
        message:
          'This address does not sign in through an organisation. Use your password or another sign-in.',
      });
    }
    let d: Discovery;
    try {
      d = await discover(c.issuer, this.fetchFn);
    } catch (e) {
      this.logger.warn(
        `SSO discovery failed for ${c.org_id}: ${(e as Error).message}`,
      );
      throw new ForbiddenException({
        code: 'SSO_PROVIDER_DOWN',
        message:
          'Your organisation’s sign-in is not answering. Try again later.',
      });
    }
    const state = randomToken(24);
    const nonce = randomToken(24);
    const verifier = randomToken(48);
    await this.prisma.ssoLoginState.deleteMany({
      where: { expires_at: { lt: now } },
    });
    await this.prisma.ssoLoginState.create({
      data: {
        state_hash: sha256(state),
        connection_id: c.id,
        nonce,
        verifier,
        expires_at: new Date(now.getTime() + STATE_MINUTES * 60_000),
      },
    });
    return {
      redirect_url: authorizationUrl(d, {
        clientId: c.client_id,
        redirectUri: this.redirectUri,
        state,
        nonce,
        verifier,
        loginHint: email,
      }),
    };
  }

  private async keys(jwksUri: string): Promise<JsonWebKey[]> {
    const hit = this.jwksCache.get(jwksUri);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.keys;
    const res = await this.fetchFn(jwksUri);
    if (!res.ok) throw new SsoError('provider', `jwks ${res.status}`);
    const body = (await res.json()) as { keys?: JsonWebKey[] };
    const keys = Array.isArray(body.keys) ? body.keys : [];
    this.jwksCache.set(jwksUri, { keys, at: Date.now() });
    return keys;
  }

  /** Where the identity provider sends the person back. Answers with the web page to go to. */
  async callback(
    q: { code?: string; state?: string; error?: string },
    req: Request,
    now = new Date(),
  ): Promise<string> {
    const fail = (reason: string) =>
      `${this.webBase}/login?error=sso_failed&reason=${encodeURIComponent(reason)}`;
    if (!q.state) return fail('state');
    const hash = sha256(q.state);
    const st = await this.prisma.ssoLoginState.findUnique({
      where: { state_hash: hash },
    });
    // Used once: a second visit with the same state finds nothing.
    const claimed = await this.prisma.ssoLoginState.deleteMany({
      where: { state_hash: hash },
    });
    if (!st || claimed.count !== 1 || st.expires_at <= now)
      return fail('expired');
    if (q.error) return fail('cancelled');
    if (!q.code) return fail('state');
    const c = await this.prisma.orgSsoConnection.findUnique({
      where: { id: st.connection_id },
      include: {
        org: { select: { id: true, status: true, seat_limit: true } },
      },
    });
    if (!c || c.status !== 'active' || c.org.status !== 'active')
      return fail('disabled');
    try {
      const d = await discover(c.issuer, this.fetchFn);
      const basic = Buffer.from(
        `${encodeURIComponent(c.client_id)}:${encodeURIComponent(this.cipher.decrypt(c.client_secret_enc))}`,
      ).toString('base64');
      const res = await this.fetchFn(d.token_endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${basic}`,
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: q.code,
          redirect_uri: this.redirectUri,
          code_verifier: st.verifier,
        }).toString(),
      });
      if (!res.ok)
        throw new SsoError('provider', `token endpoint ${res.status}`);
      const tok = (await res.json()) as { id_token?: unknown };
      if (typeof tok.id_token !== 'string')
        throw new SsoError('provider', 'no id_token');
      const claims = verifyIdToken(tok.id_token, await this.keys(d.jwks_uri), {
        issuer: c.issuer,
        audience: c.client_id,
        nonce: st.nonce,
      });
      const userId = await this.userFor(c, claims, now);
      await this.joinIfAllowed(c, userId);
      const code = randomToken(32);
      await this.prisma.ssoLoginCode.deleteMany({
        where: { expires_at: { lt: now } },
      });
      await this.prisma.ssoLoginCode.create({
        data: {
          code_hash: sha256(code),
          user_id: userId,
          connection_id: c.id,
          expires_at: new Date(now.getTime() + CODE_MINUTES * 60_000),
        },
      });
      await this.audit.record({
        action: 'sso.login',
        actor: { id: userId, role: 'student' },
        targetType: 'organisation',
        targetId: c.org_id,
        req,
      });
      // In the fragment, so it never reaches a server log or a Referer header.
      return `${this.webBase}/sso/done#code=${encodeURIComponent(code)}`;
    } catch (e) {
      const reason = e instanceof SsoError ? e.reason : 'provider';
      this.logger.warn(
        `SSO sign-in failed for ${c.org_id}: ${(e as Error).message}`,
      );
      await this.audit.record({
        action: 'sso.login',
        outcome: 'failure',
        targetType: 'organisation',
        targetId: c.org_id,
        metadata: { reason },
        req,
      });
      return fail(reason);
    }
  }

  /**
   * The Axumia account for this person. A link made before wins. Otherwise the provider must have
   * confirmed an address on one of the organisation's domains: an account with that address is
   * linked (never a staff account), or a new one is made.
   */
  async userFor(
    c: { id: string; email_domains: string[] },
    claims: {
      sub: string;
      email: string | null;
      emailVerified: boolean;
      givenName: string | null;
      familyName: string | null;
    },
    now = new Date(),
  ): Promise<string> {
    const link = await this.prisma.orgSsoLink.findUnique({
      where: { connection_id_sub: { connection_id: c.id, sub: claims.sub } },
      include: { user: { select: { status: true } } },
    });
    if (link) {
      if (link.user.status !== 'active')
        throw new SsoError('account', 'account is not active');
      await this.prisma.orgSsoLink.update({
        where: { id: link.id },
        data: { last_login_at: now },
      });
      return link.user_id;
    }
    const domain = claims.email ? domainOf(claims.email) : null;
    if (
      !claims.email ||
      !claims.emailVerified ||
      !domain ||
      !c.email_domains.includes(domain)
    ) {
      throw new SsoError(
        'email',
        'no confirmed address on the organisation domains',
      );
    }
    const existing = await this.prisma.user.findUnique({
      where: { email: claims.email },
      select: { id: true, status: true, role: true },
    });
    if (existing) {
      if (existing.status !== 'active')
        throw new SsoError('account', 'account is not active');
      if (existing.role === 'admin')
        throw new SsoError('staff', 'staff accounts sign in with a password');
      await this.prisma.orgSsoLink.create({
        data: {
          connection_id: c.id,
          sub: claims.sub,
          user_id: existing.id,
          last_login_at: now,
        },
      });
      return existing.id;
    }
    const id = randomUUID();
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.user.create({
          data: {
            id,
            email: claims.email!,
            first_name: claims.givenName,
            last_name: claims.familyName,
            role: 'student',
            is_email_verified: true,
          },
        });
        await tx.orgSsoLink.create({
          data: {
            connection_id: c.id,
            sub: claims.sub,
            user_id: id,
            last_login_at: now,
          },
        });
      });
      return id;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const again = await this.prisma.orgSsoLink.findUnique({
          where: {
            connection_id_sub: { connection_id: c.id, sub: claims.sub },
          },
        });
        if (again) return again.user_id;
      }
      throw err;
    }
  }

  /** Adds the person to the organisation when the connection allows it and a seat is free. */
  private async joinIfAllowed(
    c: { org_id: string; auto_join: boolean; org: { seat_limit: number } },
    userId: string,
  ) {
    if (!c.auto_join) return;
    const member = await this.prisma.orgMember.findUnique({
      where: { org_id_user_id: { org_id: c.org_id, user_id: userId } },
    });
    if (member) return;
    // Someone the directory switched off does not join again by signing in.
    const scim = await this.prisma.orgScimUser.findUnique({
      where: { org_id_user_id: { org_id: c.org_id, user_id: userId } },
    });
    if (scim && scim.state === 'inactive') return;
    const members = await this.prisma.orgMember.count({
      where: { org_id: c.org_id },
    });
    if (members >= c.org.seat_limit) {
      this.logger.warn(`SSO join skipped for ${c.org_id}: no free seats`);
      return;
    }
    await this.prisma.orgMember
      .create({ data: { org_id: c.org_id, user_id: userId, role: 'member' } })
      .catch(() => undefined);
  }

  /** Trades the one-time code for a session. */
  async exchange(code: string, req: Request, res: Response, now = new Date()) {
    const hash = sha256(code);
    const claimed = await this.prisma.ssoLoginCode.updateMany({
      where: { code_hash: hash, used_at: null, expires_at: { gt: now } },
      data: { used_at: now },
    });
    if (claimed.count !== 1) {
      throw new ForbiddenException({
        code: 'SSO_CODE_INVALID',
        message: 'This sign-in has expired. Please start again.',
      });
    }
    const entry = await this.prisma.ssoLoginCode.findUniqueOrThrow({
      where: { code_hash: hash },
    });
    return this.bridge.issue(req, res, entry.user_id, {
      amr: ['sso'],
      delivery: 'cookie',
      method: 'sso',
    });
  }
}
