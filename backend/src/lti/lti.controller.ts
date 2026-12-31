import {
  All,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiExcludeEndpoint,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { LtiKeysService } from './lti-keys.service';
import { LoginParams, LtiLaunchService } from './lti-launch.service';
import { LtiLaunchError } from './id-token';
import { LtiAdminService } from './lti-admin.service';
import {
  CreateLtiPlatformDto,
  DeepLinkResponseDto,
  LicenceCourseDto,
  SessionCodeDto,
  UpdateLtiPlatformDto,
} from './dto/lti-platform.dto';

/**
 * Browser-facing LTI 1.3 endpoints, outside the /api prefix so the URLs given to LMS
 * administrators stay short: /lti/login, /lti/launch, /lti/jwks, /lti/session.
 */
@ApiTags('LTI')
@Controller('lti')
export class LtiController {
  private readonly logger = new Logger(LtiController.name);

  constructor(
    private readonly keys: LtiKeysService,
    private readonly launches: LtiLaunchService,
  ) {}

  @Public()
  @Get('jwks')
  @ApiOperation({ summary: 'Public key set of the Axumia LTI tool' })
  jwks() {
    return this.keys.jwks();
  }

  /** OIDC third-party initiated login; platforms use GET or POST. */
  @Public()
  @All('login')
  @ApiExcludeEndpoint()
  async login(@Req() req: Request, @Res() res: Response) {
    const params = {
      ...(req.query as LoginParams),
      ...((req.body as LoginParams) ?? {}),
    };
    try {
      res.redirect(302, await this.launches.login(params, res));
    } catch (err) {
      res.redirect(302, this.launches.errorUrl(this.codeOf(err, 'login')));
    }
  }

  @Public()
  @Post('launch')
  @ApiExcludeEndpoint()
  async launch(@Req() req: Request, @Res() res: Response) {
    try {
      res.redirect(302, await this.launches.launch(req.body ?? {}, req, res));
    } catch (err) {
      res.redirect(302, this.launches.errorUrl(this.codeOf(err, 'launch')));
    }
  }

  /** Exchanges a launch's one-time code for a session delivered in the body (kept in memory by the web app). */
  @Public()
  @Post('session')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Start a session from an LTI launch code' })
  session(
    @Body() dto: SessionCodeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.launches.exchange(dto.code, req, res);
  }

  private codeOf(err: unknown, step: string): string {
    if (err instanceof LtiLaunchError) {
      this.logger.warn(`LTI ${step} refused: ${err.code} (${err.message})`);
      return err.code;
    }
    const code = (err as { response?: { code?: string } })?.response?.code;
    if (code) return code;
    this.logger.error(
      `LTI ${step} failed`,
      err instanceof Error ? err.stack : String(err),
    );
    return 'LAUNCH_FAILED';
  }
}

/** Deep Linking content picker for an instructor who came from their LMS. */
@ApiTags('LTI')
@ApiBearerAuth()
@Controller('lti/deep-linking')
export class LtiDeepLinkingController {
  constructor(private readonly launches: LtiLaunchService) {}

  @Get(':requestId')
  @ApiOperation({
    summary: 'Courses this institution can add to its LMS course',
  })
  options(
    @CurrentUser() user: AuthUser,
    @Param('requestId', ParseUUIDPipe) id: string,
  ) {
    return this.launches.deepLinkOptions(user.id, id);
  }

  @Post(':requestId/response')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Signed Deep Linking response to post back to the LMS',
  })
  respond(
    @CurrentUser() user: AuthUser,
    @Param('requestId', ParseUUIDPipe) id: string,
    @Body() dto: DeepLinkResponseDto,
  ) {
    return this.launches.deepLinkRespond(user.id, id, dto.picks);
  }
}

@ApiTags('LTI admin')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin/lti')
export class LtiAdminController {
  constructor(private readonly admin: LtiAdminService) {}

  @Get('tool')
  @ApiOperation({ summary: 'Values an LMS administrator needs to add Axumia' })
  tool() {
    return this.admin.toolConfiguration();
  }

  @Get('platforms')
  list() {
    return this.admin.list();
  }

  @Post('platforms')
  @Audited('lti.platform_created', { targetType: 'lti_platform' })
  create(@Body() dto: CreateLtiPlatformDto, @CurrentUser() user: AuthUser) {
    return this.admin.create(dto, user.id);
  }

  @Patch('platforms/:id')
  @Audited('lti.platform_updated', {
    targetType: 'lti_platform',
    targetParam: 'id',
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLtiPlatformDto,
  ) {
    return this.admin.update(id, dto);
  }

  @Delete('platforms/:id')
  @Audited('lti.platform_deleted', {
    targetType: 'lti_platform',
    targetParam: 'id',
  })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.remove(id);
  }

  @Post('platforms/:id/courses')
  @Audited('lti.licence_added', {
    targetType: 'lti_platform',
    targetParam: 'id',
  })
  addCourse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LicenceCourseDto,
  ) {
    return this.admin.addCourse(id, dto.course_id);
  }

  @Delete('platforms/:id/courses/:courseId')
  @Audited('lti.licence_removed', {
    targetType: 'lti_platform',
    targetParam: 'id',
  })
  removeCourse(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return this.admin.removeCourse(id, courseId);
  }

  @Get('platforms/:id/contexts')
  contexts(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.contexts(id);
  }

  @Get('contexts/:contextId/members')
  @ApiOperation({
    summary: 'Roster of an LMS course (Names and Role Provisioning Services)',
  })
  members(@Param('contextId', ParseUUIDPipe) id: string) {
    return this.admin.members(id);
  }
}
