import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { randomBytes, randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../identity/audit.service';
import { ExternalSessionBridge } from '../identity/external-session.bridge';
import { decodeJws, verifyRs256 } from '../common/jws';
import { LtiKeysService } from './lti-keys.service';
import { PlatformKeysService } from './platform-keys.service';
import {
  LaunchClaims,
  LtiLaunchError,
  canPostScores,
  sha256Hex,
  validateLaunchClaims,
} from './id-token';
import {
  DEEP_LINK_TTL_MS,
  LAUNCH_CODE_TTL_MS,
  LOGIN_STATE_TTL_MS,
} from './lti.constants';
import { DeepLinkItem, deepLinkResponseClaims } from './lti-messages';
import { LtiLicenceService } from './lti-licence.service';
import { frontendUrl } from '../config/frontend-url';

export interface LoginParams {
  iss?: string;
  login_hint?: string;
  target_link_uri?: string;
  lti_message_hint?: string;
  client_id?: string;
  lti_deployment_id?: string;
}

const token = (bytes = 32) => randomBytes(bytes).toString('base64url');

/**
 * LTI 1.3 tool side of the launch (1EdTech LTI 1.3 Core, OIDC third-party initiated login):
 * login → platform authenticates → id_token posted to the launch URL → one-time code → session.
 */
@Injectable()
export class LtiLaunchService {
  private readonly logger = new Logger(LtiLaunchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly keys: LtiKeysService,
    private readonly platformKeys: PlatformKeysService,
    private readonly bridge: ExternalSessionBridge,
    private readonly audit: AuditService,
    private readonly licences: LtiLicenceService,
  ) {}

  // ── URLs ───────────────────────────────────────────────────────────────────

  private apiBase(): string {
    return (
      this.config.get<string>('API_PUBLIC_URL') || 'http://localhost:3000'
    ).replace(/\/+$/, '');
  }

  private webBase(): string {
    return frontendUrl(this.config.get<string>('FRONTEND_URL'));
  }

  get launchUrl(): string {
    return `${this.apiBase()}/lti/launch`;
  }

  get loginUrl(): string {
    return `${this.apiBase()}/lti/login`;
  }

  errorUrl(code: string): string {
    return `${this.webBase()}/lti/error?code=${encodeURIComponent(code)}`;
  }

  private secureCookies(): boolean {
    return (
      this.config.get<string>('NODE_ENV') === 'production' ||
      this.apiBase().startsWith('https://')
    );
  }

  private stateCookieName(state: string): string {
    return `axm_lti_${sha256Hex(state).slice(0, 16)}`;
  }

  // ── Login (OIDC third-party initiated login) ────────────────────────────────

  async login(params: LoginParams, res: Response): Promise<string> {
    this.keys.assertEnabled();
    const iss = params.iss?.trim();
    const loginHint = params.login_hint;
    const target = params.target_link_uri;
    if (!iss || !loginHint || !target) {
      throw new LtiLaunchError(
        'BAD_LOGIN',
        'iss, login_hint and target_link_uri are required',
      );
    }
    const platforms = await this.prisma.ltiPlatform.findMany({
      where: {
        issuer: iss,
        is_active: true,
        ...(params.client_id ? { client_id: params.client_id } : {}),
      },
      include: { deployments: { select: { deployment_id: true } } },
    });
    if (platforms.length !== 1) {
      throw new LtiLaunchError(
        platforms.length === 0 ? 'UNKNOWN_PLATFORM' : 'AMBIGUOUS_PLATFORM',
        'platform not registered, or client_id needed',
      );
    }
    const platform = platforms[0];
    if (
      params.lti_deployment_id &&
      !platform.deployments.some(
        (d) => d.deployment_id === params.lti_deployment_id,
      )
    ) {
      throw new LtiLaunchError(
        'UNKNOWN_DEPLOYMENT',
        'deployment is not registered',
      );
    }
    let targetUrl: URL;
    try {
      targetUrl = new URL(target);
    } catch {
      throw new LtiLaunchError('BAD_TARGET', 'target_link_uri is not a URL');
    }
    const launch = new URL(this.launchUrl);
    if (
      targetUrl.origin !== launch.origin ||
      targetUrl.pathname !== launch.pathname
    ) {
      throw new LtiLaunchError(
        'BAD_TARGET',
        'target_link_uri is not this tool',
      );
    }

    const state = token();
    const nonce = token();
    await this.prisma.ltiLoginState.create({
      data: {
        state_hash: sha256Hex(state),
        nonce_hash: sha256Hex(nonce),
        platform_id: platform.id,
        target_link_uri: target.slice(0, 2048),
        expires_at: new Date(Date.now() + LOGIN_STATE_TTL_MS),
      },
    });

    // Binds the launch to this browser where the browser allows a cookie in the LMS frame.
    const secure = this.secureCookies();
    res.cookie(this.stateCookieName(state), state, {
      httpOnly: true,
      secure,
      sameSite: secure ? 'none' : 'lax',
      partitioned: secure,
      path: '/lti',
      maxAge: LOGIN_STATE_TTL_MS,
    });

    const auth = new URL(platform.auth_login_url);
    const q = auth.searchParams;
    q.set('scope', 'openid');
    q.set('response_type', 'id_token');
    q.set('response_mode', 'form_post');
    q.set('prompt', 'none');
    q.set('client_id', platform.client_id);
    q.set('redirect_uri', this.launchUrl);
    q.set('login_hint', loginHint);
    q.set('state', state);
    q.set('nonce', nonce);
    if (params.lti_message_hint)
      q.set('lti_message_hint', params.lti_message_hint);
    return auth.toString();
  }

  // ── Launch ──────────────────────────────────────────────────────────────────

  /** Verifies the posted id_token and returns where to send the browser (the web app, with a code). */
  async launch(
    body: { id_token?: string; state?: string },
    req: Request,
    res: Response,
  ): Promise<string> {
    this.keys.assertEnabled();
    const state = typeof body.state === 'string' ? body.state : '';
    const idToken = typeof body.id_token === 'string' ? body.id_token : '';
    if (!state || !idToken)
      throw new LtiLaunchError('BAD_LAUNCH', 'id_token and state are required');

    const record = await this.prisma.ltiLoginState.findUnique({
      where: { state_hash: sha256Hex(state) },
      include: {
        platform: {
          include: { deployments: { select: { deployment_id: true } } },
        },
      },
    });
    if (!record || record.expires_at < new Date()) {
      throw new LtiLaunchError('BAD_STATE', 'state is unknown or expired');
    }
    const claimed = await this.prisma.ltiLoginState.updateMany({
      where: { id: record.id, used_at: null },
      data: { used_at: new Date() },
    });
    if (claimed.count !== 1)
      throw new LtiLaunchError('STATE_REUSED', 'state was already used');

    const cookieName = this.stateCookieName(state);
    const cookieValue = readCookie(req, cookieName);
    if (cookieValue !== null && cookieValue !== state) {
      throw new LtiLaunchError(
        'STATE_MISMATCH',
        'state does not match this browser',
      );
    }
    const cookieless = cookieValue === null;
    res.clearCookie(cookieName, { path: '/lti' });

    const platform = record.platform;
    if (!platform.is_active)
      throw new LtiLaunchError('UNKNOWN_PLATFORM', 'platform is not active');

    const decoded = decodeJws(idToken);
    if (!decoded)
      throw new LtiLaunchError('BAD_TOKEN', 'id_token is not a JWT');
    const kid = decoded.header.kid;
    if (decoded.header.alg !== 'RS256' || typeof kid !== 'string') {
      throw new LtiLaunchError(
        'BAD_TOKEN',
        'id_token must be RS256 with a kid',
      );
    }
    if (decoded.payload.iss !== platform.issuer) {
      throw new LtiLaunchError('BAD_ISSUER', 'iss does not match');
    }
    const key = await this.platformKeys.keyFor(platform.jwks_url, kid);
    if (!key || !verifyRs256(decoded, key)) {
      throw new LtiLaunchError(
        'BAD_SIGNATURE',
        'id_token signature is not valid',
      );
    }

    const claims = validateLaunchClaims(decoded.payload, {
      issuer: platform.issuer,
      clientId: platform.client_id,
      nonceHash: record.nonce_hash,
      deploymentIds: platform.deployments.map((d) => d.deployment_id),
      launchUrl: this.launchUrl,
    });

    const userId = await this.userFor(platform.id, claims);
    const code = token();
    const codeData = {
      code_hash: sha256Hex(code),
      user_id: userId,
      cookieless,
      expires_at: new Date(Date.now() + LAUNCH_CODE_TTL_MS),
    };

    if (claims.messageType === 'LtiDeepLinkingRequest') {
      const dl = claims.deepLink!;
      const request = await this.prisma.ltiDeepLinkRequest.create({
        data: {
          platform_id: platform.id,
          user_id: userId,
          deployment_id: claims.deploymentId,
          return_url: dl.returnUrl,
          data: dl.data,
          accept_multiple: dl.acceptMultiple,
          accept_line_item: dl.acceptLineItem,
          expires_at: new Date(Date.now() + DEEP_LINK_TTL_MS),
        },
      });
      await this.prisma.ltiLaunchCode.create({
        data: { ...codeData, deep_link_id: request.id },
      });
    } else {
      const link = await this.recordResourceLink(platform.id, userId, claims);
      await this.prisma.ltiLaunchCode.create({
        data: { ...codeData, resource_link_id: link.id },
      });
    }

    await this.audit.record({
      action: 'lti.launch',
      actor: { id: userId, role: 'student' },
      targetType: 'lti_platform',
      targetId: platform.id,
      metadata: {
        messageType: claims.messageType,
        deploymentId: claims.deploymentId,
        cookieless,
      },
      req,
    });
    // The code goes in the fragment: browsers never send it to a server or in a Referer header.
    return `${this.webBase()}/lti/launch#code=${encodeURIComponent(code)}`;
  }

  /** The Axumia account for this LMS user. Existing accounts are never matched by email. */
  private async userFor(
    platformId: string,
    claims: LaunchClaims,
  ): Promise<string> {
    const existing = await this.prisma.ltiUserLink.findUnique({
      where: { platform_id_sub: { platform_id: platformId, sub: claims.sub } },
      include: { user: { select: { id: true, status: true } } },
    });
    if (existing) {
      if (existing.user.status !== 'active') {
        throw new LtiLaunchError('ACCOUNT_DISABLED', 'account is not active');
      }
      await this.prisma.ltiUserLink.update({
        where: { id: existing.id },
        data: { last_launch_at: new Date() },
      });
      return existing.user_id;
    }
    const id = randomUUID();
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.user.create({
          data: {
            id,
            // The LMS's email claim is not proof of ownership, so the account gets a placeholder
            // address that can never receive mail or collide with a real one (RFC 2606 .invalid).
            email: `lti-${id}@lti.invalid`,
            first_name: claims.givenName,
            last_name: claims.familyName,
            role: 'student',
            is_email_verified: false,
          },
        });
        await tx.ltiUserLink.create({
          data: { platform_id: platformId, sub: claims.sub, user_id: id },
        });
      });
      return id;
    } catch (err) {
      // Two launches for a new user at the same moment: the other one created the link.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const link = await this.prisma.ltiUserLink.findUnique({
          where: {
            platform_id_sub: { platform_id: platformId, sub: claims.sub },
          },
        });
        if (link) return link.user_id;
      }
      throw err;
    }
  }

  private async recordResourceLink(
    platformId: string,
    userId: string,
    claims: LaunchClaims,
  ) {
    const rl = claims.resourceLink!;
    const prior = await this.prisma.ltiResourceLink.findUnique({
      where: {
        platform_id_resource_link_id: {
          platform_id: platformId,
          resource_link_id: rl.id,
        },
      },
    });
    const courseId = claims.target.courseId ?? prior?.course_id ?? null;
    const lessonId = claims.target.courseId
      ? claims.target.lessonId
      : (prior?.lesson_id ?? null);
    if (!courseId)
      throw new LtiLaunchError(
        'NO_COURSE',
        'the link does not name an Axumia course',
      );

    const licensed = await this.prisma.ltiPlatformCourse.findUnique({
      where: {
        platform_id_course_id: { platform_id: platformId, course_id: courseId },
      },
      include: { course: { select: { status: true } } },
    });
    if (!licensed || licensed.course.status === 'draft') {
      throw new LtiLaunchError(
        'NOT_LICENSED',
        'this course is not licensed to your institution',
      );
    }
    if (lessonId) {
      const lesson = await this.prisma.courseLesson.findFirst({
        where: { id: lessonId, course_id: courseId },
        select: { id: true },
      });
      if (!lesson)
        throw new LtiLaunchError(
          'NO_LESSON',
          'the lesson is not part of the course',
        );
    }

    let contextDbId: string | null = null;
    if (claims.context) {
      const ctx = await this.prisma.ltiContext.upsert({
        where: {
          platform_id_context_id: {
            platform_id: platformId,
            context_id: claims.context.id,
          },
        },
        create: {
          platform_id: platformId,
          context_id: claims.context.id,
          deployment_id: claims.deploymentId,
          title: claims.context.title,
          label: claims.context.label,
          nrps_url: claims.nrpsUrl,
          ags_lineitems_url: claims.ags?.lineItems ?? null,
          ags_scopes: claims.ags?.scopes ?? [],
        },
        update: {
          deployment_id: claims.deploymentId,
          title: claims.context.title,
          label: claims.context.label,
          nrps_url: claims.nrpsUrl,
          ags_lineitems_url: claims.ags?.lineItems ?? null,
          ags_scopes: claims.ags?.scopes ?? [],
        },
      });
      contextDbId = ctx.id;
    }

    const linkData = {
      context_id: contextDbId,
      course_id: courseId,
      lesson_id: lessonId,
      title: rl.title,
      lineitem_url: claims.ags?.lineItem ?? null,
      ags_scopes: claims.ags?.scopes ?? [],
    };
    const link = await this.prisma.ltiResourceLink.upsert({
      where: {
        platform_id_resource_link_id: {
          platform_id: platformId,
          resource_link_id: rl.id,
        },
      },
      create: { platform_id: platformId, resource_link_id: rl.id, ...linkData },
      update: linkData,
    });

    await this.licences.grantAccess(platformId, userId, courseId);
    if (canPostScores(claims.ags)) {
      await this.prisma.ltiGradeLink.upsert({
        where: {
          resource_link_id_user_id: {
            resource_link_id: link.id,
            user_id: userId,
          },
        },
        create: {
          resource_link_id: link.id,
          user_id: userId,
          platform_sub: claims.sub,
        },
        update: { platform_sub: claims.sub },
      });
    }
    return link;
  }

  // ── Session hand-off ────────────────────────────────────────────────────────

  async exchange(code: unknown, req: Request, res: Response) {
    if (typeof code !== 'string' || code.length < 20 || code.length > 100) {
      throw new BadRequestException({
        code: 'LTI_CODE_INVALID',
        message: 'Launch code is missing.',
      });
    }
    const hash = sha256Hex(code);
    const claimed = await this.prisma.ltiLaunchCode.updateMany({
      where: { code_hash: hash, used_at: null, expires_at: { gt: new Date() } },
      data: { used_at: new Date() },
    });
    if (claimed.count !== 1) {
      throw new ForbiddenException({
        code: 'LTI_CODE_INVALID',
        message:
          'This launch has expired. Open the activity again from your course.',
      });
    }
    const entry = await this.prisma.ltiLaunchCode.findUniqueOrThrow({
      where: { code_hash: hash },
      include: {
        resourceLink: { select: { course_id: true, lesson_id: true } },
      },
    });
    const session = await this.bridge.issue(req, res, entry.user_id, {
      amr: ['lti'],
      delivery: 'body',
      method: 'lti',
    });
    const target = entry.resourceLink
      ? {
          kind: 'resource' as const,
          courseId: entry.resourceLink.course_id,
          lessonId: entry.resourceLink.lesson_id,
        }
      : { kind: 'deep_link' as const, requestId: entry.deep_link_id };
    return { ...session, target };
  }

  // ── Deep Linking ────────────────────────────────────────────────────────────

  private async openDeepLink(userId: string, requestId: string) {
    const request = await this.prisma.ltiDeepLinkRequest.findUnique({
      where: { id: requestId },
      include: { platform: true },
    });
    if (!request || request.user_id !== userId)
      throw new NotFoundException('Request not found');
    if (request.used_at || request.expires_at < new Date()) {
      throw new ForbiddenException({
        code: 'LTI_DEEP_LINK_EXPIRED',
        message: 'This selection has expired. Start again from your course.',
      });
    }
    return request;
  }

  /** Licensed courses and their published lessons, for the content picker. */
  async deepLinkOptions(userId: string, requestId: string) {
    const request = await this.openDeepLink(userId, requestId);
    const licensed = await this.prisma.ltiPlatformCourse.findMany({
      where: {
        platform_id: request.platform_id,
        course: { status: { not: 'draft' } },
      },
      include: {
        course: {
          select: {
            id: true,
            title: true,
            lessons: {
              where: { is_published: true },
              orderBy: { position: 'asc' },
              select: { id: true, title: true, content_type: true },
            },
          },
        },
      },
    });
    return {
      platform: request.platform.name,
      acceptMultiple: request.accept_multiple,
      courses: licensed.map((l) => l.course),
    };
  }

  async deepLinkRespond(
    userId: string,
    requestId: string,
    selection: { courseId: string; lessonId?: string | null }[],
  ): Promise<{ returnUrl: string; jwt: string }> {
    const request = await this.openDeepLink(userId, requestId);
    if (selection.length === 0)
      throw new BadRequestException('Pick at least one item');
    if (!request.accept_multiple && selection.length > 1) {
      throw new BadRequestException('Your LMS accepts one item at a time');
    }
    const items: DeepLinkItem[] = [];
    for (const pick of selection) {
      const licensed = await this.prisma.ltiPlatformCourse.findUnique({
        where: {
          platform_id_course_id: {
            platform_id: request.platform_id,
            course_id: pick.courseId,
          },
        },
        include: {
          course: { select: { title: true, description: true, status: true } },
        },
      });
      if (!licensed || licensed.course.status === 'draft') {
        throw new ForbiddenException(
          'That course is not licensed to your institution',
        );
      }
      let title = licensed.course.title;
      if (pick.lessonId) {
        const lesson = await this.prisma.courseLesson.findFirst({
          where: {
            id: pick.lessonId,
            course_id: pick.courseId,
            is_published: true,
          },
          select: { title: true },
        });
        if (!lesson)
          throw new BadRequestException(
            'That lesson is not part of the course',
          );
        title = `${licensed.course.title}: ${lesson.title}`;
      }
      items.push({
        courseId: pick.courseId,
        lessonId: pick.lessonId ?? null,
        title,
        text: pick.lessonId ? null : licensed.course.description,
      });
    }
    const claimed = await this.prisma.ltiDeepLinkRequest.updateMany({
      where: { id: request.id, used_at: null },
      data: { used_at: new Date() },
    });
    if (claimed.count !== 1)
      throw new ForbiddenException('This selection was already sent');
    const jwt = this.keys.sign(
      deepLinkResponseClaims({
        clientId: request.platform.client_id,
        issuer: request.platform.issuer,
        deploymentId: request.deployment_id,
        data: request.data,
        launchUrl: this.launchUrl,
        items,
        withLineItem: request.accept_line_item,
      }),
    );
    return { returnUrl: request.return_url, jwt };
  }

  /** Clears expired login states, codes and deep-link requests (run by the integrations sweep). */
  async purgeExpired(): Promise<void> {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await this.prisma.ltiLoginState.deleteMany({
      where: { expires_at: { lt: cutoff } },
    });
    await this.prisma.ltiLaunchCode.deleteMany({
      where: { expires_at: { lt: cutoff } },
    });
    await this.prisma.ltiDeepLinkRequest.deleteMany({
      where: { expires_at: { lt: cutoff } },
    });
  }
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}
