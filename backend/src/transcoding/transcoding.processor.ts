import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { workerOptions } from '../config/app-role';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import {
  JOB_TRANSCODE_LESSON,
  QUEUE_TRANSCODING,
} from '../queue/queue.constants';
import { contentTypeFor, transcodeToHls } from './video-transcoder';

export interface TranscodeJob {
  lessonId: string;
  videoKey: string;
}

/** Where a lesson's HLS lives in the private bucket. Each upload gets its own folder. */
export function hlsPrefix(lessonId: string, jobId: string): string {
  return `hls/${lessonId}/${jobId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

/**
 * Transcodes one uploaded lesson video into HLS and stores it next to the original
 * (platform checklist part 17). One video at a time per worker: ffmpeg uses every core.
 */
@Processor(QUEUE_TRANSCODING, workerOptions({ concurrency: 1 }))
export class TranscodingProcessor extends WorkerHost {
  private readonly logger = new Logger(TranscodingProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {
    super();
  }

  async process(
    job: Job<TranscodeJob>,
  ): Promise<{ hlsKey: string } | { skipped: string }> {
    if (job.name !== JOB_TRANSCODE_LESSON) return { skipped: 'unknown job' };
    const { lessonId, videoKey } = job.data;
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: { video_key: true, hls_key: true },
    });
    // The lesson was deleted or got another video since this job was queued
    if (!lesson || lesson.video_key !== videoKey)
      return { skipped: 'video changed' };

    await this.prisma.courseLesson.updateMany({
      where: { id: lessonId, video_key: videoKey },
      data: { transcode_status: 'processing', transcode_error: null },
    });
    const work = await fs.mkdtemp(join(tmpdir(), 'transcode-'));
    try {
      const input = join(work, 'source');
      await this.storage.downloadToFile(videoKey, input);
      const out = join(work, 'out');
      const result = await transcodeToHls(input, out);
      const prefix = hlsPrefix(lessonId, String(job.id ?? Date.now()));
      for (const file of result.files) {
        await this.storage.uploadBuffer(
          await fs.readFile(join(out, file)),
          'private',
          `${prefix}/${file}`,
          contentTypeFor(file),
        );
      }
      const hlsKey = `${prefix}/${result.master}`;
      const saved = await this.prisma.courseLesson.updateMany({
        where: { id: lessonId, video_key: videoKey },
        data: {
          hls_key: hlsKey,
          transcoded_from: videoKey,
          poster_key: result.poster ? `${prefix}/${result.poster}` : null,
          duration_s: result.durationS || undefined,
          transcode_status: 'ready',
          transcode_error: null,
        },
      });
      if (saved.count === 0) {
        await this.dropPrefix(`${prefix}/`);
        return { skipped: 'video changed' };
      }
      // The copy made from the lesson's previous video is no longer used
      const old = lesson.hls_key?.replace(/[^/]+$/, '');
      if (old && old !== `${prefix}/`) await this.dropPrefix(old);
      this.logger.log(
        `Lesson ${lessonId}: ${result.renditions.map((r) => `${r.height}p`).join(', ')} in ${result.files.length} files`,
      );
      return { hlsKey };
    } catch (err) {
      const message = (err as Error).message.slice(0, 480);
      const last = (job.attemptsMade ?? 0) + 1 >= (job.opts.attempts ?? 1);
      await this.prisma.courseLesson.updateMany({
        where: { id: lessonId, video_key: videoKey },
        data: last
          ? { transcode_status: 'failed', transcode_error: message }
          : { transcode_status: 'queued', transcode_error: message },
      });
      this.logger.error(`Transcoding lesson ${lessonId} failed: ${message}`);
      throw err;
    } finally {
      await fs.rm(work, { recursive: true, force: true });
    }
  }

  private async dropPrefix(prefix: string): Promise<void> {
    if (!prefix.startsWith('hls/')) return;
    await this.storage
      .deletePrefix('private', prefix)
      .catch((e: Error) =>
        this.logger.warn(`Could not delete ${prefix}: ${e.message}`),
      );
  }
}
