/** SCIM 2.0 (RFC 7643/7644) shapes for the Users endpoint. Groups are not supported. */

export const SCIM_USER = 'urn:ietf:params:scim:schemas:core:2.0:User';
export const SCIM_LIST = 'urn:ietf:params:scim:api:messages:2.0:ListResponse';
export const SCIM_ERROR = 'urn:ietf:params:scim:api:messages:2.0:Error';
export const SCIM_PATCH = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';

export interface ScimRow {
  id: string;
  external_id: string | null;
  user_name: string;
  state: string;
  created_at: Date;
  updated_at: Date;
  user: { first_name: string | null; last_name: string | null; email: string };
}

export function toScimUser(r: ScimRow, base: string) {
  return {
    schemas: [SCIM_USER],
    id: r.id,
    ...(r.external_id ? { externalId: r.external_id } : {}),
    userName: r.user_name,
    name: {
      givenName: r.user.first_name ?? '',
      familyName: r.user.last_name ?? '',
    },
    emails: [{ value: r.user.email, primary: true, type: 'work' }],
    active: r.state === 'active',
    meta: {
      resourceType: 'User',
      created: r.created_at.toISOString(),
      lastModified: r.updated_at.toISOString(),
      location: `${base}/scim/v2/Users/${r.id}`,
    },
  };
}

export function scimError(status: number, detail: string, scimType?: string) {
  return {
    schemas: [SCIM_ERROR],
    status: String(status),
    detail,
    ...(scimType ? { scimType } : {}),
  };
}

/** Only the filters directories send in practice: userName eq "x" and externalId eq "x". */
export function parseFilter(
  filter: string | undefined,
): { field: 'userName' | 'externalId'; value: string } | null | 'bad' {
  if (!filter) return null;
  const m = /^\s*(userName|externalId)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$/i.exec(
    filter,
  );
  if (!m) return 'bad';
  const field = m[1].toLowerCase() === 'username' ? 'userName' : 'externalId';
  return { field, value: m[2].replace(/\\(.)/g, '$1') };
}

export interface UserInput {
  userName?: string;
  externalId?: string | null;
  givenName?: string | null;
  familyName?: string | null;
  email?: string | null;
  active?: boolean;
}

export function readUser(body: unknown): UserInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = (b.name ?? {}) as Record<string, unknown>;
  const emails = Array.isArray(b.emails)
    ? (b.emails as Record<string, unknown>[])
    : [];
  const primary = emails.find((e) => e && e.primary) ?? emails[0];
  const str = (v: unknown, max: number) =>
    typeof v === 'string' ? v.trim().slice(0, max) : undefined;
  return {
    userName: str(b.userName, 254),
    externalId: b.externalId === null ? null : str(b.externalId, 255),
    givenName: str(name.givenName, 100),
    familyName: str(name.familyName, 100),
    email: primary ? (str(primary.value, 254)?.toLowerCase() ?? null) : null,
    active: typeof b.active === 'boolean' ? b.active : undefined,
  };
}

/** Applies a PatchOp. Supports replace/add of active, name and externalId, as Entra ID and Okta send them. */
export function applyPatch(body: unknown): UserInput | 'bad' {
  const b = (body ?? {}) as { schemas?: unknown; Operations?: unknown };
  if (!Array.isArray(b.Operations)) return 'bad';
  const out: UserInput = {};
  for (const raw of b.Operations as Record<string, unknown>[]) {
    const op = typeof raw?.op === 'string' ? raw.op.toLowerCase() : '';
    if (!['replace', 'add'].includes(op)) return 'bad';
    const path = typeof raw.path === 'string' ? raw.path : undefined;
    const value = raw.value;
    const set = (p: string, v: unknown) => {
      const key = p.toLowerCase();
      if (key === 'active')
        out.active = v === true || v === 'true' || v === 'True';
      else if (key === 'externalid')
        out.externalId = typeof v === 'string' ? v.slice(0, 255) : null;
      else if (key === 'name.givenname')
        out.givenName = typeof v === 'string' ? v.slice(0, 100) : null;
      else if (key === 'name.familyname')
        out.familyName = typeof v === 'string' ? v.slice(0, 100) : null;
      else if (key === 'name' && v && typeof v === 'object') {
        const n = v as Record<string, unknown>;
        if (typeof n.givenName === 'string')
          out.givenName = n.givenName.slice(0, 100);
        if (typeof n.familyName === 'string')
          out.familyName = n.familyName.slice(0, 100);
      }
    };
    if (path) set(path, value);
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Record<string, unknown>))
        set(k, v);
    } else return 'bad';
  }
  return out;
}
