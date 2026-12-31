import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Public } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import { CredentialsService } from './credentials.service';
import { JobsService } from './jobs.service';

class ClaimDto {
  @IsOptional() @IsUUID() skill_id?: string;
  @IsOptional() @IsUUID() blueprint_id?: string;
}

class RevokeDto {
  @IsString() @Length(3, 300) reason!: string;
}

class ProfileDto {
  @IsOptional() @IsString() @Length(3, 40) handle?: string;
  @IsOptional() @IsBoolean() is_public?: boolean;
  @IsOptional() @IsString() @MaxLength(160) headline?: string | null;
  @IsOptional() @IsBoolean() show_exam_scores?: boolean;
}

const JOB_TYPES = [
  'full_time',
  'part_time',
  'internship',
  'apprenticeship',
  'contract',
];

class JobDto {
  @IsString() @Length(3, 160) title!: string;
  @IsString() @Length(20, 6000) description!: string;
  @IsOptional() @IsString() @MaxLength(120) location?: string | null;
  @IsIn(JOB_TYPES) employment_type!: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsUUID('4', { each: true })
  skill_ids?: string[];
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) closes_on?: string | null;
}

class JobUpdateDto {
  @IsOptional() @IsString() @Length(3, 160) title?: string;
  @IsOptional() @IsString() @Length(20, 6000) description?: string;
  @IsOptional() @IsString() @MaxLength(120) location?: string | null;
  @IsOptional() @IsIn(JOB_TYPES) employment_type?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsUUID('4', { each: true })
  skill_ids?: string[];
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) closes_on?: string | null;
  @IsOptional() @IsIn(['open', 'closed']) status?: 'open' | 'closed';
}

class ApplyDto {
  @IsOptional() @IsString() @MaxLength(2000) message?: string;
  @IsBoolean() @Equals(true) consent!: boolean;
}

class ApplicationStatusDto {
  @IsIn(['seen', 'shortlisted', 'declined']) status!:
    'seen' | 'shortlisted' | 'declined';
}

class SupervisionDto {
  @IsUUID() blueprint_id!: string;
  @IsISO8601() opens_at!: string;
  @IsISO8601() closes_at!: string;
}

@ApiTags('credentials')
@Controller('credentials')
export class BadgesController {
  constructor(private readonly credentials: CredentialsService) {}

  @Public()
  @Get('achievements/:kind/:id')
  @ApiOperation({
    summary: 'The achievement a skill or exam badge stands for (public)',
  })
  achievement(
    @Param('kind') kind: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.credentials.achievement(kind, id);
  }

  @Get('badges/available')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Mastered skills and passed mock exams I can claim a badge for',
  })
  available(@CurrentUser() user: AuthUser) {
    return this.credentials.available(user.id);
  }

  @Get('badges')
  @ApiBearerAuth()
  mine(@CurrentUser() user: AuthUser) {
    return this.credentials.mine(user.id);
  }

  @Post('badges')
  @ApiBearerAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Claim a signed Open Badges 3.0 badge for a skill or a passed mock exam',
  })
  claim(@Body() dto: ClaimDto, @CurrentUser() user: AuthUser) {
    return this.credentials.claim(user.id, dto);
  }

  @Public()
  @Get('badges/:number/verify')
  @ApiOperation({ summary: 'Check a badge (public)' })
  verify(@Param('number') number: string) {
    return this.credentials.verify(number);
  }

  @Public()
  @Get('badges/:number/credential')
  @ApiOperation({
    summary: 'The signed credential: the VC-JWT and its decoded JSON (public)',
  })
  credential(@Param('number') number: string) {
    return this.credentials.credential(number);
  }

  @Post('admin/badges/:number/revoke')
  @Roles('admin')
  @Audited('badge.revoked')
  revoke(@Param('number') number: string, @Body() dto: RevokeDto) {
    return this.credentials.revoke(number, dto.reason);
  }

  @Get('profile')
  @ApiBearerAuth()
  profile(@CurrentUser() user: AuthUser) {
    return this.credentials.profile(user.id);
  }

  @Put('profile')
  @ApiBearerAuth()
  saveProfile(@Body() dto: ProfileDto, @CurrentUser() user: AuthUser) {
    return this.credentials.saveProfile(user.id, dto);
  }

  @Public()
  @Get('profiles/:handle')
  @ApiOperation({
    summary:
      "A learner's public skills profile, when they turned it on (public)",
  })
  publicProfile(@Param('handle') handle: string) {
    return this.credentials.publicProfile(handle);
  }
}

@ApiTags('jobs')
@ApiBearerAuth()
@Controller('jobs')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Get()
  @ApiOperation({
    summary: 'Open jobs, best match to my mastered skills first',
  })
  board(@CurrentUser() user: AuthUser) {
    return this.jobs.board(user.id);
  }

  @Post(':id/apply')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Apply, sharing my name, email, badges and certificates with this employer',
  })
  apply(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApplyDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.jobs.apply(user.id, id, dto);
  }

  @Post(':id/withdraw')
  withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.jobs.withdraw(user.id, id);
  }

  @Get('org/:orgId')
  orgJobs(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.jobs.orgJobs(user.id, orgId);
  }

  @Post('org/:orgId')
  @Audited('job.created', { targetType: 'organisation', targetParam: 'orgId' })
  create(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Body() dto: JobDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.jobs.createJob(user.id, orgId, dto);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: JobUpdateDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.jobs.updateJob(user.id, id, dto);
  }

  @Get(':id/applications')
  applications(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.jobs.applications(user.id, id);
  }

  @Patch('applications/:id')
  setStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApplicationStatusDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.jobs.setApplicationStatus(user.id, id, dto.status);
  }

  @Get('org/:orgId/supervisions')
  supervisions(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.jobs.supervisions(user.id, orgId);
  }

  @Post('org/:orgId/supervisions')
  @Audited('exam.supervision_created', {
    targetType: 'organisation',
    targetParam: 'orgId',
  })
  @ApiOperation({
    summary: 'Open a supervised mock exam window with a code for members',
  })
  createSupervision(
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Body() dto: SupervisionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.jobs.createSupervision(user.id, orgId, dto);
  }
}
