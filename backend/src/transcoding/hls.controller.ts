import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../identity/identity.decorators';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { PLAYBACK_TTL_S, TranscodingService } from './transcoding.service';

/** Rewrites each segment line of a variant playlist to a signed storage link. */
export async function signSegments(
  playlist: string,
  dir: string,
  sign: (key: string) => Promise<string>,
): Promise<string> {
  const lines = playlist.split('\n');
  const out: string[] = [];
  for (const line of lines) {
    const t = line.trim();
    if (t && !t.startsWith('#')) {
      // Only plain segment names the transcoder wrote; anything else is dropped
      if (!/^seg_\d{3,5}\.ts$/.test(t)) continue;
      out.push(await sign(`${dir}/${t}`));
    } else out.push(line);
  }
  return out.join('\n');
}

/**
 * HLS playlists of transcoded lessons (platform checklist part 17). The player gets a link
 * with a signed token from the lesson endpoint, which checks the person may watch; these
 * routes check only the token, so native players, hls.js and the phone app can all fetch them
 * without cookies. Segments are signed storage links that expire with the token.
 */
@ApiTags('Content')
@Public()
@Controller('content/hls')
export class HlsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly transcoding: TranscodingService,
  ) {}

  private async lessonHls(lessonId: string, token: string): Promise<string> {
    if (!this.transcoding.verifyPlaybackToken(lessonId, token)) {
      throw new ForbiddenException(
        'This playback link has expired. Open the lesson again.',
      );
    }
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: {
        hls_key: true,
        transcode_status: true,
        video_key: true,
        transcoded_from: true,
      },
    });
    if (
      !lesson?.hls_key ||
      lesson.transcode_status !== 'ready' ||
      lesson.transcoded_from !== lesson.video_key
    ) {
      throw new NotFoundException('This video is not ready');
    }
    return lesson.hls_key;
  }

  @Get(':lessonId/:token/master.m3u8')
  @Throttle({
    short: { limit: 10, ttl: 1000 },
    long: { limit: 300, ttl: 60_000 },
  })
  @Header('Content-Type', 'application/vnd.apple.mpegurl')
  @Header('Cache-Control', 'private, max-age=60')
  @ApiOperation({
    summary: 'HLS master playlist of a lesson video (signed link)',
  })
  async master(
    @Param('lessonId', new ParseUUIDPipe()) lessonId: string,
    @Param('token') token: string,
  ) {
    const key = await this.lessonHls(lessonId, token);
    // Variant paths are relative (v0/index.m3u8), so they resolve to the route below
    return this.storage.getPrivateText(key);
  }

  @Get(':lessonId/:token/:variant/index.m3u8')
  @Throttle({
    short: { limit: 20, ttl: 1000 },
    long: { limit: 600, ttl: 60_000 },
  })
  @Header('Content-Type', 'application/vnd.apple.mpegurl')
  @Header('Cache-Control', 'private, max-age=60')
  @ApiOperation({
    summary: 'HLS playlist of one quality, with signed segment links',
  })
  async variant(
    @Param('lessonId', new ParseUUIDPipe()) lessonId: string,
    @Param('token') token: string,
    @Param('variant') variant: string,
  ) {
    if (!/^v\d{1,2}$/.test(variant)) throw new NotFoundException();
    const master = await this.lessonHls(lessonId, token);
    const dir = `${master.replace(/\/[^/]+$/, '')}/${variant}`;
    const playlist = await this.storage.getPrivateText(`${dir}/index.m3u8`);
    return signSegments(playlist, dir, (k) =>
      this.storage.getSignedUrl(k, PLAYBACK_TTL_S),
    );
  }
}
