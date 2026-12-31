import {
  All,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiExcludeEndpoint,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { Public } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import { SsoService } from './sso.service';
import { ScimService } from './scim.service';
import { BillingService } from './billing.service';
import { DashboardService } from './dashboard.service';
import { ScimExceptionFilter } from './scim.filter';

class EmailDto {
  @IsEmail() @MaxLength(254) email!: string;
}

class CodeDto {
  @IsString() @Length(20, 200) code!: string;
}

class ConnectionDto {
  @IsString() @Length(8, 300) issuer!: string;
  @IsString() @Length(1, 300) client_id!: string;
  @IsOptional() @IsString() @Length(1, 500) client_secret?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  email_domains!: string[];
  @IsOptional() @IsBoolean() auto_join?: boolean;
}

class StatusDto {
  @IsIn(['active', 'disabled']) status!: 'active' | 'disabled';
}

class TokenDto {
  @IsString() @Length(2, 80) label!: string;
}

class ProfileDto {
  @IsString() @Length(2, 200) legal_name!: string;
  @IsOptional() @Matches(/^\d{10}$/) tin?: string | null;
  @IsOptional() @IsBoolean() vat_registered?: boolean;
  @IsOptional() @IsString() @MaxLength(300) address?: string | null;
  @IsOptional() @IsEmail() billing_email?: string | null;
}

class DraftDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) period_start!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) period_end!: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  seats?: number;
}

class IssueDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(120)
  due_days?: number;
}

class PaidDto {
  @IsString() @Length(2, 120) payment_ref!: string;
}

class VoidDto {
  @IsString() @Length(3, 300) reason!: string;
}

/** Sign-in with an organisation's own identity provider. */
@ApiTags('enterprise')
@Controller('sso')
export class SsoController {
  constructor(private readonly sso: SsoService) {}

  @Public()
  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Whether this address signs in through its organisation',
  })
  lookup(@Body() dto: EmailDto) {
    return this.sso.lookup(dto.email.toLowerCase());
  }

  @Public()
  @Post('start')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Start signing in with the organisation; answers the address to go to',
  })
  start(@Body() dto: EmailDto) {
    return this.sso.start(dto.email.toLowerCase());
  }

  @Public()
  @Get('callback')
  @ApiExcludeEndpoint()
  async callback(
    @Query() q: { code?: string; state?: string; error?: string },
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const to = await this.sso.callback(
      {
        code: typeof q.code === 'string' ? q.code : undefined,
        state: typeof q.state === 'string' ? q.state : undefined,
        error: typeof q.error === 'string' ? q.error : undefined,
      },
      req,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.redirect(302, to);
  }

  @Public()
  @Post('exchange')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Trade the one-time code for a session' })
  exchange(
    @Body() dto: CodeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.sso.exchange(dto.code, req, res);
  }
}

/** SCIM 2.0 for an organisation's directory. Authenticated by the organisation's own token. */
@ApiTags('enterprise')
@UseFilters(ScimExceptionFilter)
@Controller('scim/v2')
export class ScimController {
  constructor(private readonly scim: ScimService) {}

  private send(res: Response, status: number, body?: unknown) {
    res.status(status).type('application/scim+json');
    return body === undefined ? res.end() : res.send(JSON.stringify(body));
  }

  @Public()
  @Get('ServiceProviderConfig')
  @ApiExcludeEndpoint()
  config(@Res() res: Response) {
    return this.send(res, 200, {
      schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'],
      patch: { supported: true },
      bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
      filter: { supported: true, maxResults: 200 },
      changePassword: { supported: false },
      sort: { supported: false },
      etag: { supported: false },
      authenticationSchemes: [
        {
          type: 'oauthbearertoken',
          name: 'Bearer token',
          description: 'A token made on the organisation’s single sign-on page',
          primary: true,
        },
      ],
    });
  }

  @Public()
  @Get('Users')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiExcludeEndpoint()
  async list(
    @Headers('authorization') auth: string,
    @Query() q: Record<string, string>,
    @Res() res: Response,
  ) {
    const org = await this.scim.authenticate(auth);
    return this.send(res, 200, await this.scim.list(org, q));
  }

  @Public()
  @Get('Users/:id')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiExcludeEndpoint()
  async get(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const org = await this.scim.authenticate(auth);
    return this.send(res, 200, await this.scim.get(org, id));
  }

  @Public()
  @Post('Users')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiExcludeEndpoint()
  async create(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    const org = await this.scim.authenticate(auth);
    return this.send(res, 201, await this.scim.create(org, body));
  }

  @Public()
  @Put('Users/:id')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiExcludeEndpoint()
  async replace(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    const org = await this.scim.authenticate(auth);
    return this.send(res, 200, await this.scim.replace(org, id, body));
  }

  @Public()
  @All('Users/:id')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiExcludeEndpoint()
  async patchOrDelete(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const org = await this.scim.authenticate(auth);
    if (req.method === 'PATCH')
      return this.send(res, 200, await this.scim.patch(org, id, body));
    if (req.method === 'DELETE') {
      await this.scim.remove(org, id);
      return this.send(res, 204);
    }
    return this.send(res, 405, {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'],
      status: '405',
      detail: 'Method not allowed.',
    });
  }
}

/** Organisation managers: dashboard, sign-in status, directory tokens and invoices. */
@ApiTags('enterprise')
@ApiBearerAuth()
@Controller('organisations/:id')
export class OrgEnterpriseController {
  constructor(
    private readonly sso: SsoService,
    private readonly scim: ScimService,
    private readonly billing: BillingService,
    private readonly dash: DashboardService,
  ) {}

  @Get('dashboard')
  @ApiOperation({
    summary: 'Seats, activity, progress per course and stalled members',
  })
  dashboard(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dash.dashboard(id, user);
  }

  @Get('sso')
  @ApiOperation({
    summary: 'The organisation’s single sign-on and directory tokens (owners)',
  })
  async ssoStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    const tokens = await this.scim.tokens(id, user);
    return { connection: await this.sso.connection(id), scim_tokens: tokens };
  }

  @Post('scim-tokens')
  @Audited('org.scim_token.create')
  @ApiOperation({ summary: 'Make a directory (SCIM) token; it is shown once' })
  createToken(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: TokenDto,
  ) {
    return this.scim.createToken(id, user, dto.label.trim());
  }

  @Delete('scim-tokens/:tokenId')
  @Audited('org.scim_token.revoke')
  revokeToken(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('tokenId', ParseUUIDPipe) tokenId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.scim.revokeToken(id, user, tokenId);
  }

  @Get('billing')
  @ApiOperation({ summary: 'Billing details and invoices (owners and admins)' })
  async billingView(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return {
      profile: await this.billing.profile(id, user),
      invoices: await this.billing.invoices(id, user),
      settings: await this.billing.settings(),
    };
  }

  @Put('billing/profile')
  @Audited('org.billing.profile')
  saveProfile(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ProfileDto,
  ) {
    return this.billing.saveProfile(id, user, dto);
  }

  @Get('invoices/:invoiceId')
  invoice(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.billing.invoice(id, invoiceId, user);
  }
}

/** Axumia staff: set up sign-in and make invoices. */
@ApiTags('enterprise')
@ApiBearerAuth()
@Roles('admin')
@Controller('organisations/admin/:id')
export class AdminEnterpriseController {
  constructor(
    private readonly sso: SsoService,
    private readonly billing: BillingService,
  ) {}

  @Get('sso')
  ssoGet(@Param('id', ParseUUIDPipe) id: string) {
    return this.sso.connection(id);
  }

  @Put('sso')
  @Audited('admin.org.sso.save')
  @ApiOperation({
    summary:
      'Set up the organisation’s OpenID Connect sign-in (staff check the domains first)',
  })
  ssoSave(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConnectionDto) {
    return this.sso.saveConnection(id, dto);
  }

  @Post('sso/status')
  @HttpCode(HttpStatus.OK)
  @Audited('admin.org.sso.status')
  ssoStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto) {
    return this.sso.setStatus(id, dto.status);
  }

  @Delete('sso')
  @Audited('admin.org.sso.remove')
  ssoRemove(@Param('id', ParseUUIDPipe) id: string) {
    return this.sso.removeConnection(id);
  }

  @Post('invoices')
  @Audited('admin.org.invoice.draft')
  draft(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: DraftDto,
  ) {
    return this.billing.createDraft(id, user.id, dto);
  }

  @Post('invoices/:invoiceId/issue')
  @HttpCode(HttpStatus.OK)
  @Audited('admin.org.invoice.issue')
  issue(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Body() dto: IssueDto,
  ) {
    return this.billing.issue(id, invoiceId, dto.due_days ?? 30);
  }

  @Post('invoices/:invoiceId/paid')
  @HttpCode(HttpStatus.OK)
  @Audited('admin.org.invoice.paid')
  paid(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Body() dto: PaidDto,
  ) {
    return this.billing.markPaid(id, invoiceId, dto.payment_ref.trim());
  }

  @Post('invoices/:invoiceId/void')
  @HttpCode(HttpStatus.OK)
  @Audited('admin.org.invoice.void')
  voidIt(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Body() dto: VoidDto,
  ) {
    return this.billing.voidInvoice(id, invoiceId, dto.reason.trim());
  }
}
