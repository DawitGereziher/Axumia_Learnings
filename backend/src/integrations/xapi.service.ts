import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import axios from 'axios';
import { PrismaService } from '../prisma/prisma.service';
import { XAPI_VERSION, XapiStatement } from './xapi-statements';
import { frontendUrl } from '../config/frontend-url';

type Db = PrismaService | Prisma.TransactionClient;

const BATCH = 50;
const MAX_FORWARD_ATTEMPTS = 12;

export interface StatementPage {
  statements: unknown[];
  more: string;
}

/**
 * Keeps every xAPI statement in xapi_statements and, when XAPI_LRS_ENDPOINT is set, forwards them
 * to that Learning Record Store. A statement id is its primary key, so storing one twice is a no-op,
 * which is how xAPI treats repeats.
 */
@Injectable()
export class XapiService {
  private readonly logger = new Logger(XapiService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  homePage(): string {
    return frontendUrl(this.config.get<string>('FRONTEND_URL'));
  }

  get forwardingEnabled(): boolean {
    return !!this.config.get<string>('XAPI_LRS_ENDPOINT');
  }

  async record(
    db: Db,
    statements: XapiStatement[],
    meta: {
      userId: string | null;
      courseId: string | null;
      source?: 'axumia' | 'cmi5';
    },
  ): Promise<void> {
    if (statements.length === 0) return;
    await db.xapiStatement.createMany({
      data: statements.map((s) => ({
        id: s.id,
        user_id: meta.userId,
        course_id: meta.courseId,
        verb_id: s.verb.id,
        object_id: s.object.id,
        registration: s.context?.registration ?? null,
        source: meta.source ?? 'axumia',
        statement: s as unknown as Prisma.InputJsonValue,
        // Nothing to forward when no LRS is set up; mark as done so the sweep skips it.
        forwarded_at: this.forwardingEnabled ? null : new Date(0),
      })),
      skipDuplicates: true,
    });
  }

  /** A StatementResult page (xAPI 2.0 §4.2.2.1) of a learner's own record, newest first. */
  async page(
    where: Prisma.XapiStatementWhereInput,
    opts: { limit?: number; before?: string; baseUrl: string },
  ): Promise<StatementPage> {
    const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
    const before = opts.before ? new Date(opts.before) : null;
    const rows = await this.prisma.xapiStatement.findMany({
      where: {
        ...where,
        ...(before && !Number.isNaN(before.getTime())
          ? { stored_at: { lt: before } }
          : {}),
      },
      orderBy: [{ stored_at: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: { statement: true, stored_at: true },
    });
    const page = rows.slice(0, limit);
    const statements = page.map((r) => ({
      ...(r.statement as Record<string, unknown>),
      stored: r.stored_at.toISOString(),
      authority: {
        objectType: 'Agent',
        account: { homePage: this.homePage(), name: 'axumia-learnings' },
      },
    }));
    let more = '';
    if (rows.length > limit) {
      const url = new URL(opts.baseUrl);
      url.searchParams.set(
        'before',
        page[page.length - 1].stored_at.toISOString(),
      );
      url.searchParams.set('limit', String(limit));
      more = `${url.pathname}${url.search}`;
    }
    return { statements, more };
  }

  /** Sends unsent statements to the LRS. Returns how many were accepted. */
  async forward(): Promise<number> {
    const endpoint = this.config.get<string>('XAPI_LRS_ENDPOINT');
    if (!endpoint) return 0;
    const due = await this.prisma.xapiStatement.findMany({
      where: {
        forwarded_at: null,
        forward_attempts: { lt: MAX_FORWARD_ATTEMPTS },
        next_attempt_at: { lte: new Date() },
      },
      orderBy: { stored_at: 'asc' },
      take: BATCH,
      select: { id: true, statement: true, forward_attempts: true },
    });
    if (due.length === 0) return 0;

    const url = `${endpoint.replace(/\/+$/, '')}/statements`;
    const user = this.config.get<string>('XAPI_LRS_USERNAME') ?? '';
    const pass = this.config.get<string>('XAPI_LRS_PASSWORD') ?? '';
    const headers = {
      'Content-Type': 'application/json',
      'X-Experience-API-Version': XAPI_VERSION,
      ...(user
        ? {
            Authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`,
          }
        : {}),
    };
    const post = (body: unknown) =>
      axios.post(url, body, {
        headers,
        timeout: 15_000,
        maxRedirects: 0,
        validateStatus: () => true,
      });

    const batch = await post(due.map((d) => d.statement));
    if (batch.status >= 200 && batch.status < 300) {
      await this.markForwarded(due.map((d) => d.id));
      return due.length;
    }
    // One bad statement (or a 409 for one the LRS already has) fails the whole batch: try each.
    let accepted = 0;
    for (const row of due) {
      try {
        const res = await post(row.statement);
        if ((res.status >= 200 && res.status < 300) || res.status === 409) {
          await this.markForwarded([row.id]);
          accepted++;
        } else {
          await this.markFailed(
            row.id,
            row.forward_attempts,
            `HTTP ${res.status}`,
          );
        }
      } catch (err) {
        await this.markFailed(
          row.id,
          row.forward_attempts,
          String((err as Error).message ?? err),
        );
      }
    }
    return accepted;
  }

  private markForwarded(ids: string[]) {
    return this.prisma.xapiStatement.updateMany({
      where: { id: { in: ids } },
      data: { forwarded_at: new Date(), last_error: null },
    });
  }

  private markFailed(id: string, attempts: number, error: string) {
    const next = attempts + 1;
    this.logger.warn(
      `xAPI statement ${id} not accepted by the LRS (try ${next}): ${error}`,
    );
    return this.prisma.xapiStatement.update({
      where: { id },
      data: {
        forward_attempts: next,
        last_error: error.slice(0, 500),
        next_attempt_at: new Date(
          Date.now() + Math.min(6 * 3600_000, 60_000 * 2 ** next),
        ),
      },
    });
  }
}
