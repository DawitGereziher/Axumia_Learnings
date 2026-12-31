import { createHash, timingSafeEqual } from 'crypto';
import {
  CLAIM,
  CLOCK_LEEWAY_S,
  CONTENT_PICKER_ROLES,
  CUSTOM_COURSE,
  CUSTOM_LESSON,
  MAX_ID_TOKEN_AGE_S,
  MESSAGE,
  SCOPE,
} from './lti.constants';

/** Why a launch was refused. The code is safe to show; details stay in the logs. */
export class LtiLaunchError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface ExpectedLaunch {
  issuer: string;
  clientId: string;
  /** SHA-256 (hex) of the nonce sent at login; only the hash is stored. */
  nonceHash: string;
  deploymentIds: string[];
  launchUrl: string;
  nowS?: number;
}

export interface AgsEndpoint {
  scopes: string[];
  lineItems: string | null;
  lineItem: string | null;
}

export interface DeepLinkSettings {
  returnUrl: string;
  acceptTypes: string[];
  acceptMultiple: boolean;
  acceptLineItem: boolean;
  data: string | null;
}

export interface LaunchClaims {
  messageType: 'LtiResourceLinkRequest' | 'LtiDeepLinkingRequest';
  sub: string;
  deploymentId: string;
  roles: string[];
  givenName: string | null;
  familyName: string | null;
  context: { id: string; title: string | null; label: string | null } | null;
  resourceLink: { id: string; title: string | null } | null;
  target: { courseId: string | null; lessonId: string | null };
  ags: AgsEndpoint | null;
  nrpsUrl: string | null;
  deepLink: DeepLinkSettings | null;
  canPickContent: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const str = (v: unknown, max = 2048): string | null =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : null;
const obj = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function sameHash(value: string, expectedHex: string): boolean {
  const a = Buffer.from(sha256Hex(value), 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

function fail(code: string, message: string): never {
  throw new LtiLaunchError(code, message);
}

/** Course and lesson the launch points to: custom parameters first, then the target link query. */
function readTarget(
  custom: Record<string, unknown> | null,
  target: URL,
): { courseId: string | null; lessonId: string | null } {
  const pick = (key: string, query: string) => {
    const value = str(custom?.[key], 64) ?? target.searchParams.get(query);
    return value && UUID.test(value) ? value.toLowerCase() : null;
  };
  return {
    courseId: pick(CUSTOM_COURSE, 'course'),
    lessonId: pick(CUSTOM_LESSON, 'lesson'),
  };
}

/**
 * Checks the claims of a signature-verified LTI 1.3 id_token (LTI 1.3 Core §5, OIDC Core §3.1.3.7)
 * and returns the parts Axumia uses. The signature, `kid` and `alg` are checked before this.
 */
export function validateLaunchClaims(
  c: Record<string, unknown>,
  expected: ExpectedLaunch,
): LaunchClaims {
  const now = expected.nowS ?? Math.floor(Date.now() / 1000);

  if (c.iss !== expected.issuer) fail('BAD_ISSUER', 'iss does not match');
  const aud = Array.isArray(c.aud) ? strings(c.aud) : strings([c.aud]);
  if (!aud.includes(expected.clientId))
    fail('BAD_AUDIENCE', 'aud does not contain the client id');
  if ((aud.length > 1 || c.azp !== undefined) && c.azp !== expected.clientId) {
    fail('BAD_AZP', 'azp does not match the client id');
  }
  if (typeof c.exp !== 'number' || c.exp + CLOCK_LEEWAY_S < now)
    fail('EXPIRED', 'token expired');
  if (typeof c.iat !== 'number' || c.iat - CLOCK_LEEWAY_S > now)
    fail('BAD_IAT', 'iat in the future');
  if (now - c.iat > MAX_ID_TOKEN_AGE_S)
    fail('TOO_OLD', 'token issued too long ago');
  if (typeof c.nonce !== 'string' || !sameHash(c.nonce, expected.nonceHash)) {
    fail('BAD_NONCE', 'nonce does not match');
  }

  const sub = str(c.sub, 255);
  if (!sub) fail('NO_SUB', 'anonymous launches are not supported');

  if (c[CLAIM.version] !== '1.3.0')
    fail('BAD_VERSION', 'LTI version must be 1.3.0');
  const messageType = c[CLAIM.messageType];
  if (
    messageType !== MESSAGE.resourceLink &&
    messageType !== MESSAGE.deepLinkingRequest
  ) {
    fail('BAD_MESSAGE_TYPE', 'unsupported message type');
  }
  const deploymentId = str(c[CLAIM.deploymentId], 255);
  if (!deploymentId || !expected.deploymentIds.includes(deploymentId)) {
    fail('UNKNOWN_DEPLOYMENT', 'deployment is not registered');
  }

  const roles = strings(c[CLAIM.roles]);
  const custom = obj(c[CLAIM.custom]);
  const contextRaw = obj(c[CLAIM.context]);
  const contextId = str(contextRaw?.id, 255);
  const context = contextId
    ? {
        id: contextId,
        title: str(contextRaw?.title, 500),
        label: str(contextRaw?.label, 255),
      }
    : null;

  const launchUrl = new URL(expected.launchUrl);
  let target: URL;
  try {
    target = new URL(str(c[CLAIM.targetLinkUri]) ?? '');
  } catch {
    fail('BAD_TARGET', 'target_link_uri is missing');
  }
  if (
    target.origin !== launchUrl.origin ||
    target.pathname !== launchUrl.pathname
  ) {
    fail('BAD_TARGET', 'target_link_uri is not this tool');
  }

  const agsRaw = obj(c[CLAIM.ags]);
  const ags: AgsEndpoint | null = agsRaw
    ? {
        scopes: strings(agsRaw.scope),
        lineItems: str(agsRaw.lineitems),
        lineItem: str(agsRaw.lineitem),
      }
    : null;
  const nrpsRaw = obj(c[CLAIM.nrps]);
  const nrpsUrl =
    nrpsRaw && strings(nrpsRaw.service_versions).includes('2.0')
      ? str(nrpsRaw.context_memberships_url)
      : null;

  const canPickContent = roles.some((r) => CONTENT_PICKER_ROLES.includes(r));
  const base = {
    sub,
    deploymentId,
    roles,
    givenName: str(c.given_name, 100),
    familyName: str(c.family_name, 100),
    context,
    ags,
    nrpsUrl,
    canPickContent,
    target: readTarget(custom, target),
  };

  if (messageType === MESSAGE.deepLinkingRequest) {
    const s = obj(c[CLAIM.dlSettings]);
    const returnUrl = str(s?.deep_link_return_url);
    if (!s || !returnUrl)
      fail('BAD_DEEP_LINK', 'deep_link_return_url is missing');
    const acceptTypes = strings(s.accept_types);
    if (!acceptTypes.includes('ltiResourceLink')) {
      fail('BAD_DEEP_LINK', 'the platform does not accept LTI resource links');
    }
    if (!canPickContent)
      fail('NOT_INSTRUCTOR', 'only instructors can add content');
    return {
      ...base,
      messageType: MESSAGE.deepLinkingRequest,
      resourceLink: null,
      deepLink: {
        returnUrl,
        acceptTypes,
        acceptMultiple: s.accept_multiple !== false,
        acceptLineItem: s.accept_lineitem !== false,
        data: str(s.data, 4096),
      },
    };
  }

  const rl = obj(c[CLAIM.resourceLink]);
  const rlId = str(rl?.id, 255);
  if (!rlId) fail('NO_RESOURCE_LINK', 'resource_link.id is missing');
  return {
    ...base,
    messageType: MESSAGE.resourceLink,
    resourceLink: { id: rlId, title: str(rl?.title, 500) },
    deepLink: null,
  };
}

/** True when the platform granted Axumia the right to post scores to this resource link. */
export function canPostScores(ags: AgsEndpoint | null): boolean {
  return !!ags?.lineItem && ags.scopes.includes(SCOPE.score);
}
