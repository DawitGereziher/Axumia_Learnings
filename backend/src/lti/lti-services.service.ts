import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import type { LtiPlatform } from '@prisma/client';
import { assertSafeOutboundUrl } from '../common/outbound-url';
import { LtiKeysService } from './lti-keys.service';
import { MEDIA_TYPE, SCOPE } from './lti.constants';
import {
  ScorePayload,
  clientAssertionClaims,
  nextLink,
  scoresUrl,
} from './lti-messages';

interface CachedToken {
  token: string;
  expiresAt: number;
}

export interface Member {
  user_id: string;
  roles: string[];
  status?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  email?: string;
}

const HTTP = {
  timeout: 10_000,
  maxRedirects: 0,
  maxContentLength: 2 * 1024 * 1024,
};

/**
 * Calls to a platform's LTI Advantage services: access tokens (1EdTech Security Framework,
 * RFC 7523 client assertion), Assignment and Grade Services scores, and Names and Role
 * Provisioning Services rosters. Every URL is checked before it is called.
 */
@Injectable()
export class LtiServicesClient {
  private readonly logger = new Logger(LtiServicesClient.name);
  private readonly tokens = new Map<string, CachedToken>();

  constructor(private readonly keys: LtiKeysService) {}

  async accessToken(platform: LtiPlatform, scopes: string[]): Promise<string> {
    const scope = [...scopes].sort().join(' ');
    const cacheKey = `${platform.id} ${scope}`;
    const cached = this.tokens.get(cacheKey);
    if (cached && cached.expiresAt - 60_000 > Date.now()) return cached.token;

    await assertSafeOutboundUrl(platform.auth_token_url);
    const assertion = this.keys.sign(
      clientAssertionClaims(
        platform.client_id,
        platform.token_audience || platform.auth_token_url,
      ),
    );
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_assertion_type:
        'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: assertion,
      scope,
    });
    const res = await axios.post<{
      access_token?: string;
      expires_in?: number;
    }>(platform.auth_token_url, body.toString(), {
      ...HTTP,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
    });
    const token = res.data?.access_token;
    if (typeof token !== 'string' || !token)
      throw new Error('token response has no access_token');
    const expiresIn =
      typeof res.data.expires_in === 'number' ? res.data.expires_in : 3600;
    this.tokens.set(cacheKey, {
      token,
      expiresAt: Date.now() + expiresIn * 1000,
    });
    return token;
  }

  async postScore(
    platform: LtiPlatform,
    lineItem: string,
    score: ScorePayload,
  ): Promise<void> {
    const url = scoresUrl(lineItem);
    await assertSafeOutboundUrl(url);
    const token = await this.accessToken(platform, [SCOPE.score]);
    await axios.post(url, score, {
      ...HTTP,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': MEDIA_TYPE.score,
      },
    });
  }

  /** Every member of an LMS course, following `Link: rel="next"` up to 50 pages. */
  async members(
    platform: LtiPlatform,
    membershipsUrl: string,
  ): Promise<Member[]> {
    const token = await this.accessToken(platform, [SCOPE.nrps]);
    const all: Member[] = [];
    let next: string | null = membershipsUrl;
    for (let page = 0; next && page < 50; page++) {
      await assertSafeOutboundUrl(next);
      const res = await axios.get<{ members?: Member[] }>(next, {
        ...HTTP,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: MEDIA_TYPE.memberships,
        },
      });
      if (Array.isArray(res.data?.members)) all.push(...res.data.members);
      const link = res.headers['link'];
      next = nextLink(typeof link === 'string' ? link : null);
    }
    return all;
  }
}
