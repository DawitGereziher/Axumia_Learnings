import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Public } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import { OrganisationsService, type OrgRole } from './organisations.service';

const ROLES = ['owner', 'admin', 'member'] as const;

class CreateOrgDto {
  @IsString() @Length(2, 120) name!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) seat_limit!: number;
  @IsEmail() owner_email!: string;
}

class UpdateOrgDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  seat_limit?: number;
  @IsOptional() @IsIn(['active', 'suspended']) status?: 'active' | 'suspended';
  @IsOptional() @IsIn(['company', 'school']) kind?: 'company' | 'school';
}

class CourseRefDto {
  @IsUUID() course_id!: string;
}

class InviteDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsEmail({}, { each: true })
  emails!: string[];
  @IsIn(ROLES) role!: OrgRole;
}

class RoleDto {
  @IsIn(ROLES) role!: OrgRole;
}

class AssignDto {
  @IsUUID() course_id!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  user_ids!: string[];
}

class TokenDto {
  @IsString() @Length(20, 200) token!: string;
}

/** Organisations with seats, admins, course hand-outs and progress reports (part 33). */
@ApiTags('Organisations')
@ApiBearerAuth()
// Signed in everywhere (the global guard) except the invitation preview, which is @Public
@Controller('organisations')
export class OrganisationsController {
  constructor(private readonly orgs: OrganisationsService) {}

  // ── Platform admin ───────────────────────────────────────────────────────────

  @Get('admin')
  @Roles('admin')
  @ApiOperation({
    summary: '[Admin] Every organisation with its seats, members and courses',
  })
  listAll() {
    return this.orgs.listAll();
  }

  @Post('admin')
  @Roles('admin')
  @Audited('admin.organisation.created')
  @ApiOperation({
    summary: '[Admin] Set up an organisation and invite its first owner',
  })
  create(@Body() dto: CreateOrgDto, @CurrentUser() user: AuthUser) {
    return this.orgs.create(user.id, dto);
  }

  @Patch('admin/:id')
  @Roles('admin')
  @Audited('admin.organisation.updated')
  @ApiOperation({ summary: '[Admin] Change seats, the name, or suspend' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateOrgDto) {
    return this.orgs.update(id, dto);
  }

  @Post('admin/:id/courses')
  @Roles('admin')
  @Audited('admin.organisation.course_added')
  @ApiOperation({ summary: '[Admin] Let the organisation hand out a course' })
  addCourse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CourseRefDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orgs.addCourse(user.id, id, dto.course_id);
  }

  @Delete('admin/:id/courses/:courseId')
  @Roles('admin')
  @Audited('admin.organisation.course_removed')
  @ApiOperation({
    summary:
      '[Admin] Take a course away, with the access the organisation gave for it',
  })
  removeCourse(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return this.orgs.removeCourse(id, courseId);
  }

  // ── Invitations ──────────────────────────────────────────────────────────────

  @Post('invites/preview')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({
    short: { limit: 5, ttl: 1000 },
    long: { limit: 30, ttl: 60_000 },
  })
  @ApiOperation({ summary: 'What an invitation is for, before signing in' })
  preview(@Body() dto: TokenDto) {
    return this.orgs.previewInvite(dto.token);
  }

  @Post('invites/accept')
  @UseGuards(DAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Throttle({
    short: { limit: 5, ttl: 1000 },
    long: { limit: 30, ttl: 60_000 },
  })
  @ApiOperation({
    summary:
      'Join the organisation; the account must use the invited email address',
  })
  accept(@Body() dto: TokenDto, @CurrentUser() user: AuthUser) {
    return this.orgs.acceptInvite(dto.token, user.id);
  }

  // ── Members and their admins ─────────────────────────────────────────────────

  @Get('mine')
  @ApiOperation({ summary: 'Organisations I belong to, with my role' })
  mine(@CurrentUser() user: AuthUser) {
    return this.orgs.mine(user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: '[Owner or admin] Seats and courses' })
  overview(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orgs.overview(id, user);
  }

  @Get(':id/members')
  @ApiOperation({ summary: '[Owner or admin] Members and open invitations' })
  members(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orgs.members(id, user);
  }

  @Post(':id/invites')
  @Throttle({
    short: { limit: 2, ttl: 1000 },
    long: { limit: 20, ttl: 60_000 },
  })
  @ApiOperation({
    summary:
      '[Owner or admin] Invite people by email (up to 100 at a time, within the seats)',
  })
  invite(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InviteDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orgs.invite(id, user, dto.emails, dto.role);
  }

  @Delete(':id/invites/:inviteId')
  @ApiOperation({ summary: '[Owner or admin] Cancel an invitation' })
  cancelInvite(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('inviteId', ParseUUIDPipe) inviteId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orgs.cancelInvite(id, user, inviteId);
  }

  @Patch(':id/members/:userId')
  @ApiOperation({ summary: "[Owner or admin] Change a member's role" })
  setRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: RoleDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orgs.setRole(id, user, userId, dto.role);
  }

  @Delete(':id/members/:userId')
  @ApiOperation({
    summary:
      '[Owner or admin] Remove a member and the courses the organisation gave them',
  })
  removeMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orgs.removeMember(id, user, userId);
  }

  @Post(':id/leave')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Leave the organisation' })
  leave(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.orgs.leave(id, user.id);
  }

  @Post(':id/assignments')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "[Owner or admin] Give members one of the organisation's courses",
  })
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orgs.assign(id, user, dto.course_id, dto.user_ids);
  }

  @Delete(':id/assignments/:courseId/:userId')
  @ApiOperation({
    summary: '[Owner or admin] Take back a course the organisation gave',
  })
  unassign(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orgs.unassign(id, user, courseId, userId);
  }

  @Get(':id/report')
  @ApiOperation({
    summary:
      "[Owner or admin] Each member's progress in each course the organisation gave",
  })
  report(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orgs.report(id, user);
  }

  @Get(':id/report.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="axumia-organisation-report.csv"',
  )
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ summary: '[Owner or admin] The progress report as CSV' })
  reportCsv(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orgs.reportCsv(id, user);
  }
}
