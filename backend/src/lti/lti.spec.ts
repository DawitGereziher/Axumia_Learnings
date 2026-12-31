import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { DeepLinkResponseDto } from './dto/lti-platform.dto';
import { generateKeyPairSync } from 'crypto';
import {
  decodeJws,
  publicKeyFromJwk,
  rsaPublicJwk,
  signRs256,
  verifyRs256,
} from '../common/jws';
import {
  isNonPublicAddress,
  assertSafeOutboundUrl,
} from '../common/outbound-url';
import {
  LtiLaunchError,
  canPostScores,
  sha256Hex,
  validateLaunchClaims,
} from './id-token';
import { CLAIM, SCOPE } from './lti.constants';
import {
  buildScore,
  deepLinkResponseClaims,
  nextLink,
  scoresUrl,
  clientAssertionClaims,
} from './lti-messages';
import { retryDelayMs } from './lti-scores.service';

const COURSE = '11111111-1111-4111-8111-111111111111';
const LESSON = '22222222-2222-4222-8222-222222222222';
const NOW = 1_800_000_000;
const LAUNCH_URL = 'https://api.axumia.test/lti/launch';

function claims(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    iss: 'https://lms.example.edu',
    aud: 'client-1',
    sub: 'lms-user-42',
    exp: NOW + 300,
    iat: NOW - 5,
    nonce: 'n-123',
    given_name: 'Abebe',
    family_name: 'Kebede',
    [CLAIM.version]: '1.3.0',
    [CLAIM.messageType]: 'LtiResourceLinkRequest',
    [CLAIM.deploymentId]: 'dep-1',
    [CLAIM.targetLinkUri]: LAUNCH_URL,
    [CLAIM.resourceLink]: { id: 'rl-1', title: 'Week 1' },
    [CLAIM.roles]: [
      'http://purl.imsglobal.org/vocab/lis/v2/membership#Learner',
    ],
    [CLAIM.context]: { id: 'ctx-1', title: 'Biology 101', label: 'BIO101' },
    [CLAIM.custom]: { axumia_course_id: COURSE },
    [CLAIM.ags]: {
      scope: [SCOPE.lineItem, SCOPE.score],
      lineitems: 'https://lms.example.edu/api/lti/courses/1/line_items',
      lineitem: 'https://lms.example.edu/api/lti/courses/1/line_items/9',
    },
    ...overrides,
  };
}

const expected = {
  issuer: 'https://lms.example.edu',
  clientId: 'client-1',
  nonceHash: sha256Hex('n-123'),
  deploymentIds: ['dep-1'],
  launchUrl: LAUNCH_URL,
  nowS: NOW,
};

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof LtiLaunchError ? e.code : 'OTHER';
  }
  return 'NONE';
};

describe('LTI id_token claims', () => {
  it('accepts a valid resource link launch and reads what Axumia needs', () => {
    const c = validateLaunchClaims(claims(), expected);
    expect(c.messageType).toBe('LtiResourceLinkRequest');
    expect(c.sub).toBe('lms-user-42');
    expect(c.target).toEqual({ courseId: COURSE, lessonId: null });
    expect(c.resourceLink).toEqual({ id: 'rl-1', title: 'Week 1' });
    expect(c.context?.label).toBe('BIO101');
    expect(canPostScores(c.ags)).toBe(true);
    expect(c.canPickContent).toBe(false);
  });

  it.each([
    ['BAD_ISSUER', { iss: 'https://evil.example' }],
    ['BAD_AUDIENCE', { aud: 'someone-else' }],
    ['BAD_AZP', { aud: ['client-1', 'other'] }],
    ['BAD_AZP', { aud: ['client-1', 'other'], azp: 'other' }],
    ['EXPIRED', { exp: NOW - 120 }],
    ['BAD_IAT', { iat: NOW + 120 }],
    ['TOO_OLD', { iat: NOW - 3600 }],
    ['BAD_NONCE', { nonce: 'replayed' }],
    ['NO_SUB', { sub: '' }],
    ['BAD_VERSION', { [CLAIM.version]: '1.1' }],
    ['BAD_MESSAGE_TYPE', { [CLAIM.messageType]: 'LtiSubmissionReviewRequest' }],
    ['UNKNOWN_DEPLOYMENT', { [CLAIM.deploymentId]: 'dep-9' }],
    [
      'BAD_TARGET',
      { [CLAIM.targetLinkUri]: 'https://evil.example/lti/launch' },
    ],
    ['BAD_TARGET', { [CLAIM.targetLinkUri]: 'https://api.axumia.test/other' }],
    ['NO_RESOURCE_LINK', { [CLAIM.resourceLink]: {} }],
  ])('refuses %s', (code, override) => {
    expect(codeOf(() => validateLaunchClaims(claims(override), expected))).toBe(
      code,
    );
  });

  it('accepts several audiences when azp names this tool', () => {
    expect(() =>
      validateLaunchClaims(
        claims({ aud: ['client-1', 'other'], azp: 'client-1' }),
        expected,
      ),
    ).not.toThrow();
  });

  it('reads the course and lesson from the target link when there are no custom parameters', () => {
    const c = validateLaunchClaims(
      claims({
        [CLAIM.custom]: undefined,
        [CLAIM.targetLinkUri]: `${LAUNCH_URL}?course=${COURSE}&lesson=${LESSON}`,
      }),
      expected,
    );
    expect(c.target).toEqual({ courseId: COURSE, lessonId: LESSON });
  });

  it('ignores ids that are not UUIDs', () => {
    const c = validateLaunchClaims(
      claims({ [CLAIM.custom]: { axumia_course_id: "1' OR 1=1" } }),
      expected,
    );
    expect(c.target.courseId).toBeNull();
  });

  it('only posts scores when the score scope and a line item were granted', () => {
    const c = validateLaunchClaims(
      claims({
        [CLAIM.ags]: {
          scope: [SCOPE.lineItemReadOnly],
          lineitem: 'https://x/1',
        },
      }),
      expected,
    );
    expect(canPostScores(c.ags)).toBe(false);
  });

  describe('deep linking', () => {
    const dl = (roles: string[], settings: Record<string, unknown>) =>
      claims({
        [CLAIM.messageType]: 'LtiDeepLinkingRequest',
        [CLAIM.resourceLink]: undefined,
        [CLAIM.roles]: roles,
        [CLAIM.dlSettings]: settings,
      });
    const instructor = [
      'http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor',
    ];
    const settings = {
      deep_link_return_url: 'https://lms.example.edu/deep_links',
      accept_types: ['ltiResourceLink'],
      accept_multiple: false,
      data: 'opaque',
    };

    it('accepts an instructor request', () => {
      const c = validateLaunchClaims(dl(instructor, settings), expected);
      expect(c.deepLink).toMatchObject({
        returnUrl: 'https://lms.example.edu/deep_links',
        acceptMultiple: false,
        acceptLineItem: true,
        data: 'opaque',
      });
    });

    it('refuses learners', () => {
      expect(
        codeOf(() =>
          validateLaunchClaims(
            dl(
              ['http://purl.imsglobal.org/vocab/lis/v2/membership#Learner'],
              settings,
            ),
            expected,
          ),
        ),
      ).toBe('NOT_INSTRUCTOR');
    });

    it('refuses platforms that cannot take LTI links', () => {
      expect(
        codeOf(() =>
          validateLaunchClaims(
            dl(instructor, { ...settings, accept_types: ['file'] }),
            expected,
          ),
        ),
      ).toBe('BAD_DEEP_LINK');
    });
  });
});

describe('LTI messages', () => {
  it('puts /scores before the query string of a line item', () => {
    expect(
      scoresUrl(
        'https://lms.example.edu/api/lti/courses/1/line_items/9?type_id=3',
      ),
    ).toBe(
      'https://lms.example.edu/api/lti/courses/1/line_items/9/scores?type_id=3',
    );
    expect(scoresUrl('https://lms.example.edu/li/9/')).toBe(
      'https://lms.example.edu/li/9/scores',
    );
  });

  it('builds AGS scores with millisecond timestamps', () => {
    const at = new Date('2026-12-15T10:00:00.123Z');
    expect(
      buildScore({ platformSub: 'u1', percent: 87.456, completed: true, at }),
    ).toEqual({
      userId: 'u1',
      scoreGiven: 87.46,
      scoreMaximum: 100,
      activityProgress: 'Completed',
      gradingProgress: 'FullyGraded',
      timestamp: '2026-12-15T10:00:00.123Z',
    });
    const pending = buildScore({
      platformSub: 'u1',
      percent: null,
      completed: false,
      at,
    });
    expect(pending.scoreGiven).toBeUndefined();
    expect(pending.gradingProgress).toBe('Pending');
  });

  it('builds a client assertion for the token endpoint', () => {
    const c = clientAssertionClaims('client-1', 'https://lms/token', NOW);
    expect(c).toMatchObject({
      iss: 'client-1',
      sub: 'client-1',
      aud: 'https://lms/token',
      iat: NOW,
      exp: NOW + 300,
    });
    expect(c.jti).toMatch(/[0-9a-f-]{36}/);
  });

  it('builds a deep linking response with custom ids and a line item', () => {
    const c = deepLinkResponseClaims({
      clientId: 'client-1',
      issuer: 'https://lms.example.edu',
      deploymentId: 'dep-1',
      data: 'opaque',
      launchUrl: LAUNCH_URL,
      items: [{ courseId: COURSE, lessonId: LESSON, title: 'Biology: Cells' }],
      withLineItem: true,
      nowS: NOW,
    });
    expect(c.iss).toBe('client-1');
    expect(c.aud).toBe('https://lms.example.edu');
    expect(c[CLAIM.messageType]).toBe('LtiDeepLinkingResponse');
    expect(c[CLAIM.dlData]).toBe('opaque');
    expect(c[CLAIM.dlContentItems]).toEqual([
      {
        type: 'ltiResourceLink',
        title: 'Biology: Cells',
        url: LAUNCH_URL,
        custom: { axumia_course_id: COURSE, axumia_lesson_id: LESSON },
        lineItem: {
          scoreMaximum: 100,
          label: 'Biology: Cells',
          resourceId: LESSON,
          tag: 'axumia-lesson',
        },
      },
    ]);
  });

  it('follows RFC 8288 next links', () => {
    expect(
      nextLink(
        '<https://lms/m?p=2>; rel="next", <https://lms/m?p=9>; rel="last"',
      ),
    ).toBe('https://lms/m?p=2');
    expect(nextLink('<https://lms/m?p=9>; rel="last"')).toBeNull();
    expect(nextLink(undefined)).toBeNull();
  });

  it('backs off between failed score posts', () => {
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(3)).toBe(240_000);
    expect(retryDelayMs(30)).toBe(6 * 3600_000);
  });
});

describe('JWS helpers', () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

  it('signs and verifies RS256 with an RFC 7638 kid', () => {
    const jwk = rsaPublicJwk(privateKey);
    const jwt = signRs256({ hello: 'world' }, privateKey, { kid: jwk.kid });
    const decoded = decodeJws(jwt)!;
    expect(decoded.header).toMatchObject({ alg: 'RS256', kid: jwk.kid });
    expect(verifyRs256(decoded, publicKeyFromJwk({ ...jwk })!)).toBe(true);
  });

  it('rejects other algorithms, tampering and weak keys', () => {
    const jwt = signRs256({ a: 1 }, privateKey);
    const [h, , s] = jwt.split('.');
    const forged = decodeJws(
      `${h}.${Buffer.from('{"a":2}').toString('base64url')}.${s}`,
    )!;
    const key = publicKeyFromJwk(
      rsaPublicJwk(privateKey) as unknown as Record<string, unknown>,
    )!;
    expect(verifyRs256(forged, key)).toBe(false);
    const none = decodeJws(
      `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{}').toString('base64url')}.`,
    )!;
    expect(verifyRs256(none, key)).toBe(false);
    const weak = generateKeyPairSync('rsa', {
      modulusLength: 1024,
    }).publicKey.export({ format: 'jwk' });
    expect(publicKeyFromJwk(weak as Record<string, unknown>)).toBeNull();
    expect(decodeJws('not.a.jwt!')).toBeNull();
  });
});

describe('outbound URL checks', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.20.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    'fd00::1',
    'fe80::1',
    '::ffff:10.0.0.1',
  ])('treats %s as non-public', (ip) =>
    expect(isNonPublicAddress(ip)).toBe(true),
  );

  it.each(['8.8.8.8', '196.188.1.1', '2001:4860:4860::8888'])(
    'treats %s as public',
    (ip) => expect(isNonPublicAddress(ip)).toBe(false),
  );

  it('refuses http, credentials and private hosts in production', async () => {
    const env = { NODE_ENV: 'production' } as NodeJS.ProcessEnv;
    await expect(
      assertSafeOutboundUrl('http://8.8.8.8/x', env),
    ).rejects.toThrow('https');
    await expect(
      assertSafeOutboundUrl('https://u:p@8.8.8.8/x', env),
    ).rejects.toThrow('credentials');
    await expect(
      assertSafeOutboundUrl('https://169.254.169.254/latest', env),
    ).rejects.toThrow('non-public');
    await expect(
      assertSafeOutboundUrl('https://8.8.8.8/x', env),
    ).resolves.toBeInstanceOf(URL);
  });

  it('lets tests use localhost only when asked, and never in production', async () => {
    await expect(
      assertSafeOutboundUrl('http://localhost:9/x', {
        NODE_ENV: 'test',
        OUTBOUND_ALLOW_PRIVATE: 'true',
      } as NodeJS.ProcessEnv),
    ).resolves.toBeInstanceOf(URL);
    await expect(
      assertSafeOutboundUrl('http://localhost:9/x', {
        NODE_ENV: 'production',
        OUTBOUND_ALLOW_PRIVATE: 'true',
      } as NodeJS.ProcessEnv),
    ).rejects.toThrow();
  });
});

describe('Deep Linking response body', () => {
  const check = (body: unknown) =>
    validateSync(plainToInstance(DeepLinkResponseDto, body), {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

  it('checks each pick, not only the list', () => {
    expect(check({ picks: [{ courseId: 'not-a-uuid' }] })).not.toHaveLength(0);
    expect(
      check({
        picks: [{ courseId: '0b5c6f0e-8d0e-4a8e-9c1a-2f2f2f2f2f2f', extra: 1 }],
      }),
    ).not.toHaveLength(0);
  });

  it('accepts a course with or without a lesson', () => {
    expect(
      check({
        picks: [
          { courseId: '0b5c6f0e-8d0e-4a8e-9c1a-2f2f2f2f2f2f', lessonId: null },
          {
            courseId: '0b5c6f0e-8d0e-4a8e-9c1a-2f2f2f2f2f2f',
            lessonId: '1b5c6f0e-8d0e-4a8e-9c1a-2f2f2f2f2f2f',
          },
        ],
      }),
    ).toHaveLength(0);
  });
});
