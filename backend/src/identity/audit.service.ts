import { Injectable, Logger } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/decorators/current-user.decorator';

export interface AuditEvent {
  action: string;
  actor?: Pick<AuthUser, 'id' | 'role'> | null;
  targetType?: string;
  targetId?: string;
  outcome?: 'success' | 'failure' | 'denied';
  metadata?: Record<string, unknown>;
  req?: Request;
}

export interface AuditQuery {
  actorId?: string;
  action?: string;
  targetType?: string;
  targetId?: string;
  from?: Date;
  to?: Date;
  cursor?: string;
  limit?: number;
}

/**
 * Writes to the append-only audit_logs table (OWASP ASVS 16). The database rejects UPDATE and DELETE.
 * Never put secrets, tokens or full request bodies in metadata.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Records an event. A failure to write is logged and never breaks the request. */
  async record(event: AuditEvent): Promise<void> {
    try {
      await this.prisma.auditLog.create({ data: this.toRow(event) });
    } catch (err) {
      this.logger.error(
        `Failed to write audit event ${event.action}: ${(err as Error).message}`,
      );
    }
  }

  /** Records an event inside the caller's transaction, so the change and its record commit together. */
  async recordIn(tx: Prisma.TransactionClient, event: AuditEvent) {
    await tx.auditLog.create({ data: this.toRow(event) });
  }

  async list(q: AuditQuery) {
    const take = Math.min(Math.max(q.limit ?? 50, 1), 200);
    const where: Prisma.AuditLogWhereInput = {
      ...(q.actorId ? { actor_id: q.actorId } : {}),
      ...(q.action ? { action: q.action } : {}),
      ...(q.targetType ? { target_type: q.targetType } : {}),
      ...(q.targetId ? { target_id: q.targetId } : {}),
      ...(q.from || q.to
        ? {
            occurred_at: {
              ...(q.from ? { gte: q.from } : {}),
              ...(q.to ? { lt: q.to } : {}),
            },
          }
        : {}),
    };
    const rows = await this.prisma.auditLog.findMany({
      where,
      orderBy: [{ occurred_at: 'desc' }, { id: 'desc' }],
      take: take + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > take;
    const items = hasMore ? rows.slice(0, take) : rows;
    return { items, nextCursor: hasMore ? items[items.length - 1].id : null };
  }

  private toRow(event: AuditEvent): Prisma.AuditLogCreateInput {
    const req = event.req;
    const ua = req?.headers['user-agent'];
    const requestId = req?.headers['x-request-id'];
    return {
      action: event.action,
      actor_id: event.actor?.id ?? null,
      actor_role: event.actor?.role ?? null,
      target_type: event.targetType ?? null,
      target_id: event.targetId ?? null,
      outcome: event.outcome ?? 'success',
      metadata: (event.metadata ?? undefined) as
        Prisma.InputJsonValue | undefined,
      ip: req?.ip ? String(req.ip).slice(0, 64) : null,
      user_agent: ua ? String(ua).slice(0, 512) : null,
      request_id: requestId ? String(requestId).slice(0, 100) : null,
    };
  }
}
