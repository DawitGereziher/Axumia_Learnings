import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Public } from '../identity/identity.decorators';
import { AgeGateService } from './age/age-gate.service';
import { ConsentService } from './consent/consent.service';
import { CONSENT_PURPOSE } from './privacy.constants';
import { DataExportService } from './export/data-export.service';
import { AccountDeletionService } from './deletion/account-deletion.service';
import { contextOf } from './sessions';
import {
  CodeDto,
  ConsentUpdateDto,
  GuardianDecisionDto,
  GuardianRequestDto,
  OnboardingDto,
} from './dto/privacy.dto';

@ApiTags('Privacy')
@ApiBearerAuth()
@Controller('privacy')
export class PrivacyController {
  constructor(
    private readonly ageGate: AgeGateService,
    private readonly consents: ConsentService,
    private readonly exporter: DataExportService,
    private readonly deletion: AccountDeletionService,
  ) {}

  @Get('status')
  @ApiOperation({
    summary:
      'What the account still needs (date of birth, terms, guardian approval) and its privacy choices',
  })
  status(@CurrentUser() user: AuthUser) {
    return this.ageGate.status(user.id);
  }

  @Post('onboarding')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Records date of birth, acceptance of the current terms and the marketing choice',
  })
  onboarding(
    @CurrentUser() user: AuthUser,
    @Body() dto: OnboardingDto,
    @Req() req: Request,
  ) {
    return this.ageGate.completeOnboarding(user.id, dto, contextOf(req));
  }

  @Post('guardian')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'A learner under the consent age asks a parent or guardian to approve the account',
  })
  requestGuardian(
    @CurrentUser() user: AuthUser,
    @Body() dto: GuardianRequestDto,
  ) {
    return this.ageGate.requestGuardianConsent(user.id, dto.guardian_email);
  }

  @Public()
  @Get('guardian/:token')
  @ApiOperation({ summary: 'What a parent or guardian is asked to approve' })
  describeGuardian(@Param('token') token: string) {
    return this.ageGate.describeGuardianRequest(token);
  }

  @Public()
  @Post('guardian/:token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'A parent or guardian approves or refuses' })
  decideGuardian(
    @Param('token') token: string,
    @Body() dto: GuardianDecisionDto,
    @Req() req: Request,
  ) {
    return this.ageGate.decideGuardianRequest(
      token,
      dto.decision,
      contextOf(req),
    );
  }

  @Get('consents')
  @ApiOperation({ summary: 'Current consent choices, newest per purpose' })
  consentsOf(@CurrentUser() user: AuthUser) {
    return this.consents.current(user.id);
  }

  @Put('consents')
  @ApiOperation({ summary: 'Changes the marketing email choice' })
  async updateConsents(
    @CurrentUser() user: AuthUser,
    @Body() dto: ConsentUpdateDto,
    @Req() req: Request,
  ) {
    await this.consents.record(
      user.id,
      [
        {
          purpose: CONSENT_PURPOSE.MARKETING_EMAIL,
          granted: dto.marketing_email,
        },
      ],
      'settings',
      contextOf(req),
    );
    return this.consents.current(user.id);
  }

  @Get('export')
  @ApiOperation({
    summary:
      'Downloads everything held about the account as JSON (3 a day at most)',
  })
  async export(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.exporter.export(user.id);
    const day = data.generated_at.slice(0, 10);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="axumia-my-data-${day}.json"`,
    );
    return data;
  }

  @Get('deletion/blockers')
  @ApiOperation({
    summary: 'Payments or sessions that must finish before the account can go',
  })
  async deletionBlockers(@CurrentUser() user: AuthUser) {
    return { blockers: await this.deletion.blockers(user.id) };
  }

  @Post('deletion')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Emails a code to confirm deleting the account' })
  requestDeletion(@CurrentUser() user: AuthUser) {
    return this.deletion.request(user.id);
  }

  @Post('deletion/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Confirms with the emailed code: signs out everywhere and deletes the account after the waiting period',
  })
  confirmDeletion(@CurrentUser() user: AuthUser, @Body() dto: CodeDto) {
    return this.deletion.confirm(user.id, dto.code);
  }

  @Delete('deletion')
  @ApiOperation({ summary: 'Keeps the account during the waiting period' })
  cancelDeletion(@CurrentUser() user: AuthUser) {
    return this.deletion.cancel(user.id);
  }
}
