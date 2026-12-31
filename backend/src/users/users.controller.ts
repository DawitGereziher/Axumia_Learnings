import type { Request } from 'express';
import {
  Controller,
  Delete,
  Get,
  Patch,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  ParseIntPipe,
  ParseUUIDPipe,
  DefaultValuePipe,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiConsumes,
  ApiBody,
} from '@nestjs/swagger';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import {
  CurrentUser,
  AuthUser,
} from '../common/decorators/current-user.decorator';
import { InstructorOnboardingService } from './onboarding/instructor-onboarding.service';
import { AccountSessionsService } from './sessions/account-sessions.service';
import { UsersService } from './users.service';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import {
  SubmitInstructorProfileDto,
  UpdateRichInstructorProfileDto,
  SubmitKycApplicationDto,
  CreateInstructorReviewDto,
  UpdateKycStatusDto,
} from './dto/instructor-profile.dto';
import { StorageService } from '../storage/storage.service';
import { AdminService } from '../admin/admin.service';
import { BadRequestException } from '@nestjs/common';
import { Public, RequireVerifiedEmail } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import { RequireParticipation } from '../privacy/age/participation.guard';

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(
    private usersService: UsersService,
    private storageService: StorageService,
    private adminService: AdminService,
    private sessions: AccountSessionsService,
    private onboarding: InstructorOnboardingService,
  ) {}

  // ── Student: My Profile ──────────────────────────────────────────────────

  @Get('me')
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary: 'Get current user profile with instructor profile if applicable',
  })
  async getMe(@CurrentUser() user: AuthUser) {
    return this.usersService.getProfile(user.id);
  }

  @Patch('me')
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary: 'Update current user profile (name, phone, image URL)',
  })
  async updateMe(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(user.id, dto);
  }

  @Patch('me/preferences')
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary: 'Set language, time zone and calendar (null clears a choice)',
  })
  async updatePreferences(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdatePreferencesDto,
  ) {
    return this.usersService.updatePreferences(user.id, dto);
  }

  // ── Becoming an instructor (part 13) ─────────────────────────────────────

  @Get('me/instructor-onboarding')
  @ApiOperation({
    summary:
      'My steps from sign-up to teaching: profile, photo, identity check, first course',
  })
  instructorOnboarding(@CurrentUser('id') userId: string) {
    return this.onboarding.forUser(userId);
  }

  // ── Where I'm signed in (part 12) ────────────────────────────────────────

  @Get('me/sessions')
  @ApiOperation({
    summary: 'The devices and browsers my account is signed in on',
  })
  listMySessions(@CurrentUser() user: AuthUser) {
    return this.sessions.list(user);
  }

  @Post('me/sessions/sign-out-others')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sign out everywhere except here' })
  signOutOtherSessions(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.sessions.revokeOthers(user, req);
  }

  @Delete('me/sessions/:id')
  @ApiOperation({ summary: 'Sign out one device or browser' })
  signOutSession(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ) {
    return this.sessions.revoke(user, id, req);
  }

  // ── Student: Avatar Upload ───────────────────────────────────────────────

  @Post('me/avatar')
  @UseGuards(DAuthGuard)
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({
    summary: 'Upload a new avatar/profile picture directly to R2',
  })
  async uploadAvatar(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('No file provided');

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.mimetype)) {
      throw new BadRequestException(
        'Only JPEG, PNG, WebP, and GIF images are allowed',
      );
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new BadRequestException('Avatar must be under 5 MB');
    }

    const ext = file.originalname.split('.').pop() || 'jpg';
    const key = this.storageService.buildKey(
      'profile',
      user.id,
      `avatar.${ext}`,
    );

    // Get a pre-signed PUT URL — return it so the client can upload directly
    const uploadUrl = await this.storageService.getUploadUrl(
      'public',
      key,
      file.mimetype,
    );

    // Also persist the public URL to the user record immediately
    const publicDomain = process.env.NEXT_PUBLIC_R2_PUBLIC_DOMAIN || '';
    const imageUrl = publicDomain
      ? `${publicDomain}/${key}`
      : uploadUrl.split('?')[0];

    await this.usersService.updateProfile(user.id, { image: imageUrl });

    return { uploadUrl, imageUrl, key };
  }

  // ── Student: Dashboard ───────────────────────────────────────────────────

  @Get('me/dashboard')
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      'Get student dashboard: enrolled courses with progress, upcoming bookings, certificates, XP',
  })
  async getDashboard(@CurrentUser() user: AuthUser) {
    return this.usersService.getStudentDashboard(user.id);
  }

  // ── Student: Purchases ───────────────────────────────────────────────────

  @Get('me/purchases')
  @UseGuards(DAuthGuard)
  @ApiOperation({ summary: 'Get current user course purchases' })
  async getMyPurchases(@CurrentUser() user: AuthUser) {
    return this.usersService.getPurchases(user.id);
  }

  // ── Instructor: KYC ──────────────────────────────────────────────────────

  @Post('me/instructor-profile')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary: 'Submit / update instructor KYC profile (triggers admin review)',
  })
  async submitInstructorProfile(
    @CurrentUser() user: AuthUser,
    @Body() dto: SubmitInstructorProfileDto,
  ) {
    return this.usersService.submitInstructorProfile(user.id, dto);
  }

  @Post('me/kyc')
  @RequireParticipation()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      'Submit comprehensive instructor KYC application (Fayda FAN, ID photos, selfie, liveness)',
  })
  async submitKyc(
    @CurrentUser() user: AuthUser,
    @Body() dto: SubmitKycApplicationDto,
  ) {
    return this.usersService.submitKycApplication(user.id, dto);
  }

  @Get('me/kyc')
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      'Your own KYC application and its review status (decrypted for you only)',
  })
  async getOwnKyc(@CurrentUser() user: AuthUser) {
    return this.usersService.getOwnKycApplication(user.id);
  }

  @Patch('me/instructor-profile/rich')
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary:
      '[Instructor] Update rich profile — bio, skills, social links, etc.',
  })
  async updateRichProfile(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateRichInstructorProfileDto,
  ) {
    return this.usersService.updateRichInstructorProfile(user.id, dto);
  }

  // ── Public: Instructor Directory ─────────────────────────────────────────

  @Public()
  @Get('instructors')
  @ApiOperation({
    summary: 'Browse approved instructors (paginated, optional search)',
  })
  async listInstructors(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('search') search?: string,
  ) {
    return this.usersService.listInstructors(page, limit, search);
  }

  @Public()
  @Get('instructors/:profileId/public')
  @ApiOperation({
    summary: 'Get full public instructor profile — courses, reviews, stats',
  })
  async getPublicProfile(@Param('profileId') profileId: string) {
    return this.usersService.getPublicInstructorProfile(profileId);
  }

  /**
   * @deprecated Use GET /instructors/:profileId/public for full public data.
   * This kept for backward compatibility.
   */
  @Public()
  @Get('instructors/:id')
  @ApiOperation({
    summary: 'Get instructor public profile (alias for /public endpoint)',
  })
  async getInstructor(@Param('id') id: string) {
    return this.usersService.getPublicInstructorProfile(id);
  }

  // ── Public: Instructor Reviews ────────────────────────────────────────────

  @Post('instructors/:profileId/reviews')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @UseGuards(DAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Submit a review for an instructor (must be enrolled in one of their courses)',
  })
  async createInstructorReview(
    @Param('profileId') profileId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateInstructorReviewDto,
  ) {
    return this.usersService.createInstructorReview(user.id, profileId, dto);
  }

  // ── Public: Instructor Follow ─────────────────────────────────────────────

  @Post('instructors/:profileId/follow')
  @UseGuards(DAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Toggle follow/unfollow for an instructor' })
  async toggleFollow(
    @Param('profileId') profileId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.usersService.toggleFollowInstructor(user.id, profileId);
  }

  @Public()
  @Get('instructors/:profileId/follow-status')
  @ApiOperation({
    summary: 'Get follow status and follower count for an instructor',
  })
  async getFollowStatus(
    @Param('profileId') profileId: string,
    @Req() req: any,
  ) {
    const userId: string | null = req.user?.id ?? null;
    return this.usersService.getFollowStatus(userId, profileId);
  }

  // ── Admin ─────────────────────────────────────────────────────────────────

  @Patch('admin/:userId/kyc')
  @Audited('admin.kyc.decided', {
    targetType: 'user',
    targetParam: 'userId',
    bodyFields: ['status'],
  })
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: '[Admin] Approve or reject instructor KYC' })
  async updateKyc(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateKycStatusDto,
    @CurrentUser() admin: AuthUser,
  ) {
    // One code path for KYC decisions: the admin service's (A-05).
    return this.adminService.updateKycStatusForUser(
      userId,
      dto.status,
      dto.notes,
      admin.id,
    );
  }
}
