import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { scimError } from './scim';

/** Errors from the SCIM endpoints in the shape directories expect (RFC 7644 §3.12). */
@Catch()
export class ScimExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ScimExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    let status = 500;
    let detail = 'Something went wrong.';
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (
        typeof body === 'object' &&
        body !== null &&
        (body as { schemas?: unknown }).schemas
      ) {
        res
          .status(status)
          .type('application/scim+json')
          .send(JSON.stringify(body));
        return;
      }
      detail = exception.message;
    } else {
      this.logger.error((exception as Error)?.stack ?? String(exception));
    }
    res
      .status(status)
      .type('application/scim+json')
      .send(JSON.stringify(scimError(status, detail)));
  }
}
