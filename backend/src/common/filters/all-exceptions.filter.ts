import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { reportError } from '../../observability/error-reporter';
import { routeLabel } from '../../observability/http-observability';

/**
 * AllExceptionsFilter — single normalized error shape for all consumers.
 *
 * Handles:
 *   - NestJS HttpException (validation, guards, manual throws)
 *   - Prisma errors (P2002 unique, P2025 not found)
 *   - Unknown errors (never leaks stack traces in production)
 *
 * Response shape:
 *   { statusCode, message, error, code?, path, timestamp, requestId? }
 *
 * `requestId` is the ID in the X-Request-Id header and on every log line for the request, so a
 * user can quote it to support. Unexpected errors (500) are sent to error tracking.
 *
 * `code` is a stable machine-readable reason (e.g. MFA_REQUIRED, EMAIL_NOT_VERIFIED) that clients branch on;
 * it is only present when the thrower set one in UPPER_SNAKE_CASE.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let error = 'Internal Server Error';
    let code: string | undefined;

    // ── NestJS HttpException ──────────────────────────────────────────────────
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        const body = res as Record<string, unknown>;
        message = (body.message as string | string[]) ?? exception.message;
        if (
          typeof body.code === 'string' &&
          /^[A-Z][A-Z0-9_]{1,63}$/.test(body.code)
        ) {
          code = body.code;
        }
      }
      error = HttpStatus[status] ?? 'Error';

      // ── Prisma known errors ───────────────────────────────────────────────────
    } else if (isPrismaError(exception)) {
      switch (exception.code) {
        case 'P2002': // Unique constraint violation
          status = HttpStatus.CONFLICT;
          message = 'A record with this value already exists';
          error = 'Conflict';
          break;
        case 'P2025': // Record not found
          status = HttpStatus.NOT_FOUND;
          message = 'Record not found';
          error = 'Not Found';
          break;
        case 'P2003': // Foreign key constraint
          status = HttpStatus.BAD_REQUEST;
          message = 'Invalid reference: related record does not exist';
          error = 'Bad Request';
          break;
        default:
          status = HttpStatus.INTERNAL_SERVER_ERROR;
          message = 'Database error';
          error = 'Internal Server Error';
          this.logger.error(
            `Prisma error ${exception.code}: ${exception.message}`,
            exception.meta,
          );
      }

      // ── Unknown / unexpected errors ───────────────────────────────────────────
    } else {
      this.logger.error(
        `Unhandled exception on ${request.method} ${request.url}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
      // In production never expose internals
      if (process.env.NODE_ENV !== 'production') {
        message =
          exception instanceof Error ? exception.message : String(exception);
      }
    }

    // 503 is a planned answer (a dependency is down and readiness already reports it).
    const unavailable: number = HttpStatus.SERVICE_UNAVAILABLE;
    const httpStatus: number = status;
    if (httpStatus >= 500 && httpStatus !== unavailable) {
      const user = (request as Request & { user?: { id?: unknown } }).user;
      reportError(exception, {
        source: 'http',
        method: request.method,
        route: routeLabel(request, httpStatus),
        userId: typeof user?.id === 'string' ? user.id : undefined,
      });
    }

    const requestId = (request as Request & { id?: unknown }).id;
    response.status(status).json({
      statusCode: status,
      error,
      message,
      ...(code ? { code } : {}),
      path: request.url,
      timestamp: new Date().toISOString(),
      ...(typeof requestId === 'string' ? { requestId } : {}),
    });
  }
}

// ── Type guard for Prisma errors ──────────────────────────────────────────────
function isPrismaError(
  err: unknown,
): err is { code: string; message: string; meta?: unknown } {
  if (typeof err !== 'object' || err === null) return false;
  const obj = err as Record<string, unknown>;
  return typeof obj.code === 'string' && obj.code.startsWith('P');
}
