import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { assertSafeOutboundUrl, UnsafeUrlError } from '../common/outbound-url';
import { LtiKeysService } from './lti-keys.service';
import { LtiLaunchService } from './lti-launch.service';
import { LtiLicenceService } from './lti-licence.service';
import { LtiServicesClient } from './lti-services.service';
import {
  CreateLtiPlatformDto,
  UpdateLtiPlatformDto,
} from './dto/lti-platform.dto';

/** Admin side of LTI: platform registrations, licences and rosters. */
@Injectable()
export class LtiAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: LtiKeysService,
    private readonly launch: LtiLaunchService,
    private readonly licences: LtiLicenceService,
    private readonly client: LtiServicesClient,
  ) {}

  /** What an LMS administrator enters when adding Axumia as an external tool. */
  toolConfiguration() {
    return {
      enabled: this.keys.enabled,
      login_url: this.launch.loginUrl,
      launch_url: this.launch.launchUrl,
      redirect_uris: [this.launch.launchUrl],
      deep_linking_url: this.launch.launchUrl,
      jwks_url: this.launch.loginUrl.replace(/\/login$/, '/jwks'),
      key_id: this.keys.jwk?.kid ?? null,
      scopes: [
        'https://purl.imsglobal.org/spec/lti-ags/scope/lineitem',
        'https://purl.imsglobal.org/spec/lti-ags/scope/score',
        'https://purl.imsglobal.org/spec/lti-nrps/scope/contextmembership.readonly',
      ],
      messages: ['LtiResourceLinkRequest', 'LtiDeepLinkingRequest'],
      custom_parameters: {
        axumia_course_id: '<course id>',
        axumia_lesson_id: '<optional lesson id>',
      },
    };
  }

  private async checkUrls(urls: (string | undefined)[]) {
    for (const url of urls) {
      if (!url) continue;
      try {
        await assertSafeOutboundUrl(url);
      } catch (err) {
        const why =
          err instanceof UnsafeUrlError ? err.message : 'cannot be resolved';
        throw new BadRequestException(`${url} ${why}`);
      }
    }
  }

  list() {
    return this.prisma.ltiPlatform.findMany({
      orderBy: { created_at: 'desc' },
      include: {
        deployments: { select: { deployment_id: true } },
        courses: {
          select: { course_id: true, course: { select: { title: true } } },
        },
        _count: { select: { userLinks: true, resourceLinks: true } },
      },
    });
  }

  async create(dto: CreateLtiPlatformDto, actorId: string) {
    await this.checkUrls([
      dto.auth_login_url,
      dto.auth_token_url,
      dto.jwks_url,
    ]);
    try {
      return await this.prisma.ltiPlatform.create({
        data: {
          name: dto.name,
          issuer: dto.issuer,
          client_id: dto.client_id,
          auth_login_url: dto.auth_login_url,
          auth_token_url: dto.auth_token_url,
          jwks_url: dto.jwks_url,
          token_audience: dto.token_audience || null,
          created_by: actorId,
          deployments: {
            create: [...new Set(dto.deployment_ids)].map((d) => ({
              deployment_id: d,
            })),
          },
          courses: {
            create: [...new Set(dto.course_ids ?? [])].map((c) => ({
              course_id: c,
            })),
          },
        },
        include: { deployments: true, courses: true },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new BadRequestException(
          'This issuer and client id are already registered',
        );
      }
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2003'
      ) {
        throw new BadRequestException('One of the courses does not exist');
      }
      throw err;
    }
  }

  async update(id: string, dto: UpdateLtiPlatformDto) {
    await this.get(id);
    await this.checkUrls([
      dto.auth_login_url,
      dto.auth_token_url,
      dto.jwks_url,
    ]);
    return this.prisma.$transaction(async (tx) => {
      if (dto.deployment_ids) {
        await tx.ltiDeployment.deleteMany({
          where: {
            platform_id: id,
            deployment_id: { notIn: dto.deployment_ids },
          },
        });
        for (const d of new Set(dto.deployment_ids)) {
          await tx.ltiDeployment.upsert({
            where: {
              platform_id_deployment_id: { platform_id: id, deployment_id: d },
            },
            create: { platform_id: id, deployment_id: d },
            update: {},
          });
        }
      }
      return tx.ltiPlatform.update({
        where: { id },
        data: {
          name: dto.name,
          auth_login_url: dto.auth_login_url,
          auth_token_url: dto.auth_token_url,
          jwks_url: dto.jwks_url,
          token_audience: dto.token_audience,
          is_active: dto.is_active,
        },
        include: { deployments: true },
      });
    });
  }

  private async get(id: string) {
    const platform = await this.prisma.ltiPlatform.findUnique({
      where: { id },
    });
    if (!platform) throw new NotFoundException('Platform not found');
    return platform;
  }

  async addCourse(id: string, courseId: string) {
    await this.get(id);
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
    });
    if (!course) throw new NotFoundException('Course not found');
    await this.prisma.ltiPlatformCourse.upsert({
      where: {
        platform_id_course_id: { platform_id: id, course_id: courseId },
      },
      create: { platform_id: id, course_id: courseId },
      update: {},
    });
    return { licensed: true };
  }

  async removeCourse(id: string, courseId: string) {
    await this.get(id);
    const revoked = await this.licences.revokeLicence(id, courseId);
    return { licensed: false, learnersRevoked: revoked };
  }

  /** Deletes a registration after ending every enrolment its licences created. */
  async remove(id: string) {
    await this.get(id);
    const courses = await this.prisma.ltiPlatformCourse.findMany({
      where: { platform_id: id },
    });
    let revoked = 0;
    for (const c of courses)
      revoked += await this.licences.revokeLicence(id, c.course_id);
    await this.prisma.ltiPlatform.delete({ where: { id } });
    return { deleted: true, learnersRevoked: revoked };
  }

  /** Current roster of an LMS course (NRPS). */
  async members(contextDbId: string) {
    const ctx = await this.prisma.ltiContext.findUnique({
      where: { id: contextDbId },
      include: { platform: true },
    });
    if (!ctx) throw new NotFoundException('Context not found');
    if (!ctx.nrps_url)
      throw new BadRequestException(
        'The LMS did not offer a roster for this course',
      );
    const members = await this.client.members(ctx.platform, ctx.nrps_url);
    const links = await this.prisma.ltiUserLink.findMany({
      where: {
        platform_id: ctx.platform_id,
        sub: { in: members.map((m) => m.user_id) },
      },
      select: { sub: true, user_id: true },
    });
    const bySub = new Map(links.map((l) => [l.sub, l.user_id]));
    return {
      context: { id: ctx.id, title: ctx.title, label: ctx.label },
      members: members.map((m) => ({
        lmsUserId: m.user_id,
        name:
          m.name ??
          ([m.given_name, m.family_name].filter(Boolean).join(' ') || null),
        roles: m.roles,
        status: m.status ?? 'Active',
        axumiaUserId: bySub.get(m.user_id) ?? null,
      })),
    };
  }

  contexts(platformId: string) {
    return this.prisma.ltiContext.findMany({
      where: { platform_id: platformId },
      orderBy: { updated_at: 'desc' },
      select: {
        id: true,
        context_id: true,
        title: true,
        label: true,
        nrps_url: true,
        updated_at: true,
      },
    });
  }
}
