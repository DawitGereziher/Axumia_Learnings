import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import {
  JOB_TRANSCODE_LESSON,
  QUEUE_TRANSCODING,
} from '../queue/queue.constants';

/** How long a playback link works; a lesson is watched within it, and segments within that. */
export const PLAYBACK_TTL_S = 6 * 3600;

/**
 * Queues uploaded lesson videos for HLS transcoding and signs playback links (platform
 * checklist part 17). The worker is TranscodingProcessor.
 */
@Injectable()
export class TranscodingService {
  private readonly logger = new Logger(TranscodingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @InjectQueue(QUEUE_TRANSCODING) private readonly queue: Queue,
  ) {}

  /** Off with TRANSCODING_ENABLED=false (then the original file plays, as before). */
  get enabled(): boolean {
    return this.config.get<string>('TRANSCODING_ENABLED') !== 'false';
  }

  /** Queues a lesson's uploaded video. Safe to call twice for the same file. */
  async enqueue(lessonId: string, videoKey: string): Promise<void> {
    if (!this.enabled) return;
    const jobId = `lesson-${lessonId}-${createHash('sha1').update(videoKey).digest('hex').slice(0, 12)}`;
    try {
      await this.prisma.courseLesson.updateMany({
        where: { id: lessonId, video_key: videoKey },
        data: { transcode_status: 'queued', transcode_error: null },
      });
      await this.queue.add(
        JOB_TRANSCODE_LESSON,
        { lessonId, videoKey },
        {
          jobId,
          attempts: 3,
          backoff: { type: 'exponential', delay: 60_000 },
          removeOnComplete: { count: 200 },
          removeOnFail: { count: 200 },
        },
      );
    } catch (err) {
      // The original file still plays; transcoding can be queued again from the editor
      this.logger.warn(
        `Could not queue transcoding of ${lessonId}: ${(err as Error).message}`,
      );
    }
  }

  private secret(): string {
    const s =
      this.config.get<string>('PLAYBACK_TOKEN_SECRET') ||
      this.config.get<string>('JWT_SECRET');
    if (!s) throw new Error('JWT_SECRET is not set');
    return s;
  }

  /** A token that lets one person's player read one lesson's playlists until it expires. */
  playbackToken(lessonId: string, userId: string, now = Date.now()): string {
    const exp = Math.floor(now / 1000) + PLAYBACK_TTL_S;
    const payload = `${lessonId}.${userId}.${exp}`;
    const sig = createHmac('sha256', this.secret())
      .update(`hls:${payload}`)
      .digest('base64url');
    return `${Buffer.from(`${userId}.${exp}`).toString('base64url')}.${sig}`;
  }

  /** Whether a token is valid for this lesson and not expired. */
  verifyPlaybackToken(
    lessonId: string,
    token: string,
    now = Date.now(),
  ): boolean {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return false;
    const [userId, expText] = Buffer.from(encoded, 'base64url')
      .toString('utf8')
      .split('.');
    const exp = Number(expText);
    if (!userId || !Number.isFinite(exp) || exp * 1000 < now) return false;
    const expected = createHmac('sha256', this.secret())
      .update(`hls:${lessonId}.${userId}.${exp}`)
      .digest('base64url');
    const a = Buffer.from(expected);
    const b = Buffer.from(sig);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
