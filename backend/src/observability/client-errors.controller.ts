import { Body, Controller, HttpCode, Logger, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../identity/identity.decorators';
import { ClientErrorDto } from './client-errors.dto';
import { reportClientError } from './error-reporter';
import { appMetrics } from './metrics';
import { redact } from './redact';

/** Drops query strings and fragments from web addresses in a stack (they can hold tokens). */
export function stripQueries(text: string): string {
  // Keeps a stack frame's :line:column, which comes after the query in browser stacks
  return text.replace(
    /(https?:\/\/[^\s?#)]+)[?#][^\s)]*?(?=(?::\d+:\d+)?(?:[\s)]|$))/g,
    '$1',
  );
}

function clean(text: string): string {
  return redact(stripQueries(text));
}

/**
 * Errors from the web app and the phone app (platform checklist part 7). Both send what they
 * could not recover from here, and the API logs it, counts it and passes it to the same error
 * tracking as its own errors (docs/operations/OBSERVABILITY.md). Open to everyone, since a crash
 * can happen before sign-in; throttled and size-limited, and nothing that identifies the person
 * is kept: no user, no address, no IP.
 */
@ApiTags('Telemetry')
@Controller('telemetry')
export class ClientErrorsController {
  private readonly log = new Logger('ClientError');

  @Public()
  @Post('client-errors')
  @HttpCode(204)
  @Throttle({
    short: { limit: 3, ttl: 1000 },
    long: { limit: 30, ttl: 60_000 },
  })
  @ApiOperation({
    summary: 'Report an error the web or phone app could not recover from',
  })
  report(@Body() dto: ClientErrorDto): void {
    appMetrics.clientErrors.inc({ platform: dto.platform });
    const message = clean(dto.message);
    this.log.warn({
      msg: 'client error',
      platform: dto.platform,
      kind: dto.kind,
      message,
      where: dto.where,
      release: dto.release,
      environment: dto.environment,
    });
    reportClientError({
      ...dto,
      message,
      stack: dto.stack && clean(dto.stack),
    });
  }
}
