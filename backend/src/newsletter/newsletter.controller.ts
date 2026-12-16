import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../identity/identity.decorators';
import { Roles } from '../common/decorators/roles.decorator';
import { Audited } from '../identity/audited.decorator';
import { NewsletterService } from './newsletter.service';
import { SubscribeNewsletterDto } from './newsletter.dto';

/** Newsletter sign-up and unsubscribe, open to everyone. */
@ApiTags('Newsletter')
@Controller('newsletter')
export class NewsletterController {
  constructor(private readonly newsletter: NewsletterService) {}

  @Public()
  @Post('subscribe')
  @HttpCode(200)
  // Five sign-ups a minute from one address is plenty for a person and slows down list stuffing.
  @Throttle({
    short: { limit: 2, ttl: 1000 },
    long: { limit: 5, ttl: 60_000 },
  })
  @ApiOperation({
    summary:
      'Join the newsletter (same answer whether or not the address is already on the list)',
  })
  subscribe(@Body() dto: SubscribeNewsletterDto) {
    return this.newsletter.subscribe(dto.email, dto.source);
  }

  /**
   * POST only, so a mail scanner that opens the link does not unsubscribe anyone. Also serves
   * one-click unsubscribe (RFC 8058), where the token is in the link's query.
   */
  @Public()
  @Post('unsubscribe')
  @HttpCode(200)
  @Throttle({ long: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Leave the newsletter with the emailed token' })
  @ApiQuery({ name: 'token', required: true })
  unsubscribe(@Query('token') token?: string) {
    // The body is not read: a one-click request carries only "List-Unsubscribe=One-Click".
    return this.newsletter.unsubscribe(token);
  }
}

@ApiTags('Admin — Newsletter')
@Roles('admin')
@Controller('admin/newsletter')
export class NewsletterAdminController {
  constructor(private readonly newsletter: NewsletterService) {}

  @Get('export')
  @Audited('admin.newsletter.exported')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="axumia-newsletter.csv"')
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ summary: 'Current newsletter subscribers as CSV' })
  exportCsv() {
    return this.newsletter.exportCsv();
  }
}
