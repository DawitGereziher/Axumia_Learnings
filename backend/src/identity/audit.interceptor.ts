import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { Observable, catchError, tap, throwError } from 'rxjs';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { AuditService } from './audit.service';
import { AUDITED_KEY, AuditedOptions } from './audited.decorator';

/** Writes one audit record per call of an @Audited() route, after the outcome is known. */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const meta = this.reflector.get<
      (AuditedOptions & { action: string }) | undefined
    >(AUDITED_KEY, context.getHandler());
    if (!meta || context.getType() !== 'http') return next.handle();

    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const params = (req.params ?? {}) as Record<string, string>;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fields: Record<string, unknown> = {};
    for (const f of meta.bodyFields ?? []) {
      if (body[f] !== undefined) fields[f] = body[f];
    }
    const base = {
      action: meta.action,
      actor: req.user ? { id: req.user.id, role: req.user.role } : null,
      targetType: meta.targetType,
      targetId: meta.targetParam ? params[meta.targetParam] : undefined,
      req,
    };

    return next.handle().pipe(
      tap(() => {
        void this.audit.record({
          ...base,
          outcome: 'success',
          metadata: Object.keys(fields).length ? fields : undefined,
        });
      }),
      catchError((err: unknown) => {
        const status = err instanceof HttpException ? err.getStatus() : 500;
        void this.audit.record({
          ...base,
          outcome: status === 401 || status === 403 ? 'denied' : 'failure',
          metadata: { ...fields, status },
        });
        return throwError(() => err);
      }),
    );
  }
}
