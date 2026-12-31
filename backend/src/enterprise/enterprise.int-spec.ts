/**
 * Organisation sign-in, SCIM provisioning, seat invoices and the dashboard against a real
 * database (phase G). The identity provider is a stand-in that signs real ID tokens.
 *
 *   FINANCE_TEST_DATABASE_URL=postgresql://... npm run test:int
 */
import { ConfigService } from '@nestjs/config';
import { generateKeyPairSync, randomUUID } from 'crypto';
import { signRs256 } from '../common/jws';
import type { Request, Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../identity/audit.service';
import { ExternalSessionBridge } from '../identity/external-session.bridge';
import { OrganisationsService } from '../organisations/organisations.service';
import { SsoService } from './sso.service';
import { ScimService } from './scim.service';
import { BillingService } from './billing.service';
import { DashboardService } from './dashboard.service';
import { pkceChallenge, type FetchLike } from './oidc';

const url = process.env.FINANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const ISSUER = 'https://idp.example.test';

suite('organisation sign-in, SCIM and invoices (database)', () => {
  let prisma: PrismaService;
  let sso: SsoService;
  let scim: ScimService;
  let billing: BillingService;
  let dash: DashboardService;
  let orgs: OrganisationsService;
  const tag = randomUUID().slice(0, 8);
  const domain = `school-${tag}.test`;
  let orgId: string;
  let owner: string;
  const req = {
    headers: {},
    ip: '127.0.0.1',
    socket: {},
  } as unknown as Request;
  const res = {} as Response;
  const issued: string[] = [];

  // ── stand-in identity provider ──
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const pending = new Map<string, { nonce: string; challenge: string }>();
  let nextClaims: Record<string, unknown> = {};
  const idp: FetchLike = async (u, init) => {
    const json = (status: number, body: unknown) => ({
      ok: status < 300,
      status,
      json: async () => body,
    });
    if (u === `${ISSUER}/.well-known/openid-configuration`) {
      return json(200, {
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/authorize`,
        token_endpoint: `${ISSUER}/token`,
        jwks_uri: `${ISSUER}/jwks`,
      });
    }
    if (u === `${ISSUER}/jwks`)
      return json(200, {
        keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }],
      });
    if (u === `${ISSUER}/token`) {
      const form = new URLSearchParams(init?.body ?? '');
      const auth = Buffer.from(
        String(init?.headers?.Authorization).replace('Basic ', ''),
        'base64',
      ).toString();
      const p = pending.get(form.get('code') ?? '');
      if (
        auth !== 'client-1:secret-1' ||
        !p ||
        pkceChallenge(form.get('code_verifier') ?? '') !== p.challenge
      ) {
        return json(400, { error: 'invalid_grant' });
      }
      pending.delete(form.get('code')!);
      const now = Math.floor(Date.now() / 1000);
      const id_token = signRs256(
        {
          iss: ISSUER,
          aud: 'client-1',
          iat: now,
          exp: now + 300,
          nonce: p.nonce,
          ...nextClaims,
        },
        privateKey,
        { kid: 'k1' },
      );
      return json(200, { id_token, access_token: 'x' });
    }
    return json(404, {});
  };
  /** Runs the browser part: start, "sign in" at the provider, come back. */
  const signIn = async (email: string, claims: Record<string, unknown>) => {
    const { redirect_url } = await sso.start(email);
    const u = new URL(redirect_url);
    const code = randomUUID();
    pending.set(code, {
      nonce: u.searchParams.get('nonce')!,
      challenge: u.searchParams.get('code_challenge')!,
    });
    nextClaims = claims;
    const state = u.searchParams.get('state')!;
    return { to: await sso.callback({ code, state }, req), state };
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const config = new ConfigService({
      FRONTEND_URL: 'https://learn.example.test',
      API_PUBLIC_URL: 'https://api.example.test',
      ORG_SEAT_MONTHLY_PRICE_ETB: '150',
    });
    const bridge = new ExternalSessionBridge();
    bridge.bind(async (_req, _res, userId) => {
      issued.push(userId);
      return { ok: true, userId };
    });
    orgs = new OrganisationsService(prisma, config, {
      add: jest.fn(),
    } as never);
    sso = new SsoService(prisma, config, new AuditService(prisma), bridge);
    sso.fetchFn = idp;
    scim = new ScimService(prisma, config, orgs);
    billing = new BillingService(prisma, config);
    dash = new DashboardService(prisma, orgs);

    owner = randomUUID();
    await prisma.user.create({
      data: {
        id: owner,
        email: `owner-${tag}@${domain}`,
        role: 'student',
        is_email_verified: true,
      },
    });
    const org = await prisma.organisation.create({
      data: {
        name: `School ${tag}`,
        seat_limit: 4,
        created_by: owner,
        kind: 'school',
      },
    });
    orgId = org.id;
    await prisma.orgMember.create({
      data: { org_id: orgId, user_id: owner, role: 'owner' },
    });
    await sso.saveConnection(orgId, {
      issuer: `${ISSUER}/`,
      client_id: 'client-1',
      client_secret: 'secret-1',
      email_domains: [domain],
    });
  });

  afterAll(async () => {
    await prisma.orgInvoice.deleteMany({ where: { org_id: orgId } });
    await prisma.orgBillingProfile.deleteMany({ where: { org_id: orgId } });
    await prisma.organisation.deleteMany({ where: { id: orgId } });
    await prisma.user.deleteMany({
      where: { email: { endsWith: `@${domain}` } },
    });
    await prisma.$disconnect();
  });

  it('signs a new person in, makes their account and adds them to the school', async () => {
    await expect(sso.start(`a@${domain}`)).rejects.toThrow(/does not sign in/); // still switched off
    await sso.setStatus(orgId, 'active');
    expect(await sso.lookup(`a@${domain}`)).toMatchObject({
      sso: true,
      organisation: `School ${tag}`,
    });

    const email = `hana-${tag}@${domain}`;
    const { to } = await signIn(email, {
      sub: 'sub-hana',
      email,
      email_verified: true,
      given_name: 'Hana',
    });
    expect(to).toMatch(/^https:\/\/learn\.example\.test\/sso\/done#code=/);
    const code = decodeURIComponent(to.split('#code=')[1]);
    await sso.exchange(code, req, res);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(issued.at(-1)).toBe(user.id);
    expect(user).toMatchObject({ first_name: 'Hana', is_email_verified: true });
    expect(
      await prisma.orgMember.count({
        where: { org_id: orgId, user_id: user.id },
      }),
    ).toBe(1);
    await expect(sso.exchange(code, req, res)).rejects.toThrow(/expired/); // used once

    // Same person again: same account, through the link even if the address changed.
    const again = await signIn(email, {
      sub: 'sub-hana',
      email: `renamed-${tag}@${domain}`,
      email_verified: true,
    });
    await sso.exchange(
      decodeURIComponent(again.to.split('#code=')[1]),
      req,
      res,
    );
    expect(issued.at(-1)).toBe(user.id);
  });

  it('refuses unconfirmed addresses, other domains, staff accounts and reused states', async () => {
    const r1 = await signIn(`x-${tag}@${domain}`, {
      sub: 's2',
      email: `x-${tag}@${domain}`,
      email_verified: false,
    });
    expect(r1.to).toContain('reason=email');
    const r2 = await signIn(`y-${tag}@${domain}`, {
      sub: 's3',
      email: `y-${tag}@elsewhere.test`,
      email_verified: true,
    });
    expect(r2.to).toContain('reason=email');

    const staff = `staff-${tag}@${domain}`;
    await prisma.user.create({
      data: {
        id: randomUUID(),
        email: staff,
        role: 'admin',
        is_email_verified: true,
      },
    });
    const r3 = await signIn(staff, {
      sub: 's4',
      email: staff,
      email_verified: true,
    });
    expect(r3.to).toContain('reason=staff');

    expect(await sso.callback({ code: 'c', state: r3.state }, req)).toContain(
      'reason=expired',
    );
  });

  it('provisions people from the directory, inviting those who already have an account', async () => {
    const { token } = await scim.createToken(
      orgId,
      { id: owner, role: 'student' },
      'Entra ID',
    );
    expect(await scim.authenticate(`Bearer ${token}`)).toBe(orgId);
    await expect(
      scim.authenticate('Bearer axscim_wrongwrongwrongwrongwrong'),
    ).rejects.toThrow();

    const created = await scim.create(orgId, {
      userName: `abel-${tag}@${domain}`,
      externalId: 'ext-abel',
      name: { givenName: 'Abel', familyName: 'Girma' },
    });
    expect(created.active).toBe(true);
    const abel = await prisma.user.findUniqueOrThrow({
      where: { email: `abel-${tag}@${domain}` },
    });
    expect(
      await prisma.orgMember.count({
        where: { org_id: orgId, user_id: abel.id },
      }),
    ).toBe(1);
    await expect(
      scim.create(orgId, { userName: `abel-${tag}@${domain}` }),
    ).rejects.toThrow(/already/);

    // Someone with their own account gets an invite and shows as inactive until they accept.
    const own = `own-${tag}@${domain}`;
    const ownId = randomUUID();
    await prisma.user.create({
      data: {
        id: ownId,
        email: own,
        role: 'student',
        first_name: 'Mine',
        is_email_verified: true,
      },
    });
    const invited = await scim.create(orgId, {
      userName: own,
      name: { givenName: 'Changed' },
    });
    expect(invited.active).toBe(false);
    expect(
      await prisma.orgInvite.count({ where: { org_id: orgId, email: own } }),
    ).toBe(1);
    await scim.patch(orgId, invited.id, {
      Operations: [
        { op: 'replace', path: 'name.givenName', value: 'Directory' },
      ],
    });
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: ownId } }))
        .first_name,
    ).toBe('Mine');

    const list = await scim.list(orgId, { filter: `externalId eq "ext-abel"` });
    expect(list.totalResults).toBe(1);

    // Switching Abel off removes him from the school, never his account.
    const off = await scim.patch(orgId, created.id, {
      Operations: [{ op: 'Replace', path: 'active', value: 'False' }],
    });
    expect(off.active).toBe(false);
    expect(
      await prisma.orgMember.count({
        where: { org_id: orgId, user_id: abel.id },
      }),
    ).toBe(0);
    expect(await prisma.user.count({ where: { id: abel.id } })).toBe(1);
    await scim.remove(orgId, created.id);
    await expect(scim.get(orgId, created.id)).rejects.toThrow(/not found/);
  });

  it('makes, issues and records payment of seat invoices with VAT', async () => {
    const draft = await billing.createDraft(orgId, owner, {
      period_start: '2027-01-01',
      period_end: '2027-03-31',
    });
    expect(draft).toMatchObject({
      seats: 4,
      subtotal_cents: 4 * 15_000 * 3,
      vat_cents: 27_000,
      total_cents: 207_000,
      status: 'draft',
    });
    expect(
      await billing.invoices(orgId, { id: owner, role: 'student' }),
    ).toHaveLength(0); // drafts are staff-only
    await expect(billing.issue(orgId, draft.id)).rejects.toThrow(
      /BILLING_SELLER_TIN/,
    );

    const withTin = new BillingService(
      prisma,
      new ConfigService({
        ORG_SEAT_MONTHLY_PRICE_ETB: '150',
        BILLING_SELLER_TIN: '0012345678',
      }),
    );
    await expect(withTin.issue(orgId, draft.id)).rejects.toThrow(
      /billing details/,
    );
    await billing.saveProfile(
      orgId,
      { id: owner, role: 'student' },
      {
        legal_name: `School ${tag} PLC`,
        tin: '0098765432',
        vat_registered: true,
      },
    );
    const issuedInv = await withTin.issue(
      orgId,
      draft.id,
      30,
      new Date('2027-01-02T08:00:00Z'),
    );
    expect(issuedInv.number).toMatch(/^AXM-2027-\d{6}$/);
    expect(issuedInv.buyer).toMatchObject({
      name: `School ${tag} PLC`,
      tin: '0098765432',
    });
    const paid = await withTin.markPaid(orgId, draft.id, 'CBE transfer 123');
    expect(paid.status).toBe('paid');
    await expect(
      withTin.voidInvoice(orgId, draft.id, 'mistake'),
    ).rejects.toThrow(/credit/);
    expect(
      await billing.invoices(orgId, { id: owner, role: 'student' }),
    ).toHaveLength(1);
  });

  it('summarises the school for its managers only', async () => {
    const d = await dash.dashboard(orgId, { id: owner, role: 'student' });
    expect(d).toMatchObject({ kind: 'school', seats: { limit: 4 } });
    expect(d.skills).not.toBeNull();
    const member = await prisma.orgMember.findFirstOrThrow({
      where: { org_id: orgId, role: 'member' },
    });
    await expect(
      dash.dashboard(orgId, { id: member.user_id, role: 'student' }),
    ).rejects.toThrow();
  });
});
