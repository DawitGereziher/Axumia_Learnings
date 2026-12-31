import { randomUUID } from 'crypto';
import { CLAIM, MESSAGE, CUSTOM_COURSE, CUSTOM_LESSON } from './lti.constants';

/** Builders for the messages Axumia sends to a platform (pure; signed by LtiKeysService). */

/** `{lineitem}/scores`, keeping any query string the platform put on the line item URL (AGS 2.0 §3.4). */
export function scoresUrl(lineItem: string): string {
  const url = new URL(lineItem);
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/scores`;
  return url.toString();
}

export type ActivityProgress =
  'Initialized' | 'Started' | 'InProgress' | 'Submitted' | 'Completed';
export type GradingProgress =
  'FullyGraded' | 'Pending' | 'PendingManual' | 'Failed' | 'NotReady';

export interface ScorePayload {
  userId: string;
  scoreGiven?: number;
  scoreMaximum?: number;
  activityProgress: ActivityProgress;
  gradingProgress: GradingProgress;
  timestamp: string;
  comment?: string;
}

/** An AGS score. `timestamp` carries milliseconds so platforms keep the newest one. */
export function buildScore(input: {
  platformSub: string;
  percent: number | null;
  completed: boolean;
  at?: Date;
  comment?: string;
}): ScorePayload {
  const score: ScorePayload = {
    userId: input.platformSub,
    activityProgress: input.completed ? 'Completed' : 'InProgress',
    gradingProgress: input.completed ? 'FullyGraded' : 'Pending',
    timestamp: (input.at ?? new Date()).toISOString(),
  };
  if (input.percent !== null) {
    score.scoreGiven = Math.max(
      0,
      Math.min(100, Math.round(input.percent * 100) / 100),
    );
    score.scoreMaximum = 100;
  }
  if (input.comment) score.comment = input.comment.slice(0, 1000);
  return score;
}

/** RFC 7523 client assertion for the 1EdTech Security Framework client-credentials grant. */
export function clientAssertionClaims(
  clientId: string,
  audience: string,
  nowS = Math.floor(Date.now() / 1000),
) {
  return {
    iss: clientId,
    sub: clientId,
    aud: audience,
    iat: nowS,
    exp: nowS + 300,
    jti: randomUUID(),
  };
}

export interface DeepLinkItem {
  courseId: string;
  lessonId: string | null;
  title: string;
  text?: string | null;
}

/** Claims of an LtiDeepLinkingResponse (Deep Linking 2.0 §4.2). */
export function deepLinkResponseClaims(input: {
  clientId: string;
  issuer: string;
  deploymentId: string;
  data: string | null;
  launchUrl: string;
  items: DeepLinkItem[];
  withLineItem: boolean;
  nowS?: number;
}) {
  const now = input.nowS ?? Math.floor(Date.now() / 1000);
  const contentItems = input.items.map((item) => {
    const custom: Record<string, string> = { [CUSTOM_COURSE]: item.courseId };
    if (item.lessonId) custom[CUSTOM_LESSON] = item.lessonId;
    const ci: Record<string, unknown> = {
      type: 'ltiResourceLink',
      title: item.title.slice(0, 255),
      url: input.launchUrl,
      custom,
    };
    if (item.text) ci.text = item.text.slice(0, 1000);
    if (input.withLineItem) {
      ci.lineItem = {
        scoreMaximum: 100,
        label: item.title.slice(0, 255),
        resourceId: item.lessonId ?? item.courseId,
        tag: item.lessonId ? 'axumia-lesson' : 'axumia-course',
      };
    }
    return ci;
  });
  const claims: Record<string, unknown> = {
    iss: input.clientId,
    aud: input.issuer,
    iat: now,
    exp: now + 600,
    nonce: randomUUID(),
    [CLAIM.messageType]: MESSAGE.deepLinkingResponse,
    [CLAIM.version]: '1.3.0',
    [CLAIM.deploymentId]: input.deploymentId,
    [CLAIM.dlContentItems]: contentItems,
  };
  if (input.data !== null) claims[CLAIM.dlData] = input.data;
  return claims;
}

/** Next page from an RFC 8288 Link header (NRPS paging). */
export function nextLink(header: string | null | undefined): string | null {
  if (!header) return null;
  for (const part of header.split(',')) {
    const m = part.match(/<([^>]+)>\s*;(.*)/);
    if (m && /rel\s*=\s*"?next"?/i.test(m[2])) return m[1].trim();
  }
  return null;
}
