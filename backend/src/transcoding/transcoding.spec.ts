import { signSegments } from './hls.controller';
import { TranscodingService, PLAYBACK_TTL_S } from './transcoding.service';
import { TranscodingProcessor, hlsPrefix } from './transcoding.processor';
import * as transcoder from './video-transcoder';

const config = (extra: Record<string, string> = {}) => ({
  get: (k: string) =>
    ({ JWT_SECRET: 'secret-0123456789abcdef0123456789abcdef', ...extra })[k],
});

function service(extra?: Record<string, string>) {
  const prisma = {
    courseLesson: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  const queue = { add: jest.fn().mockResolvedValue(undefined) };
  return {
    svc: new TranscodingService(
      prisma as never,
      config(extra) as never,
      queue as never,
    ),
    prisma,
    queue,
  };
}

describe('transcoding (part 17)', () => {
  it('queues each upload once, marked queued', async () => {
    const { svc, queue, prisma } = service();
    await svc.enqueue('l1', 'video/u1/a.mp4');
    await svc.enqueue('l1', 'video/u1/a.mp4');
    expect(queue.add.mock.calls[0][2].jobId).toBe(
      queue.add.mock.calls[1][2].jobId,
    );
    expect(prisma.courseLesson.updateMany.mock.calls[0][0]).toEqual({
      where: { id: 'l1', video_key: 'video/u1/a.mp4' },
      data: { transcode_status: 'queued', transcode_error: null },
    });
  });

  it('can be switched off', async () => {
    const { svc, queue } = service({ TRANSCODING_ENABLED: 'false' });
    await svc.enqueue('l1', 'k');
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('signs playback links for one lesson until they expire', () => {
    const { svc } = service();
    const now = Date.now();
    const token = svc.playbackToken('l1', 'u1', now);
    expect(svc.verifyPlaybackToken('l1', token, now)).toBe(true);
    expect(svc.verifyPlaybackToken('l2', token, now)).toBe(false);
    expect(
      svc.verifyPlaybackToken('l1', token, now + (PLAYBACK_TTL_S + 5) * 1000),
    ).toBe(false);
    expect(svc.verifyPlaybackToken('l1', `${token}x`, now)).toBe(false);
    expect(svc.verifyPlaybackToken('l1', 'nonsense', now)).toBe(false);
  });

  it('signs only the segments the transcoder wrote', async () => {
    const playlist =
      '#EXTM3U\n#EXTINF:6.0,\nseg_000.ts\n#EXTINF:6.0,\nhttps://evil.example/x.ts\n#EXT-X-ENDLIST\n';
    const out = await signSegments(playlist, 'hls/l1/j/v0', (k) =>
      Promise.resolve(`https://signed/${k}`),
    );
    expect(out).toContain('https://signed/hls/l1/j/v0/seg_000.ts');
    expect(out).not.toContain('evil');
    expect(out).toContain('#EXT-X-ENDLIST');
  });
});

describe('TranscodingProcessor (part 17)', () => {
  function processor(videoKey: string | null) {
    const prisma = {
      courseLesson: {
        findUnique: jest
          .fn()
          .mockResolvedValue(
            videoKey === null
              ? null
              : { video_key: videoKey, hls_key: 'hls/l1/old/master.m3u8' },
          ),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const storage = {
      downloadToFile: jest.fn().mockResolvedValue(undefined),
      uploadBuffer: jest.fn().mockResolvedValue(undefined),
      deletePrefix: jest.fn().mockResolvedValue(undefined),
    };
    return {
      p: new TranscodingProcessor(prisma as never, storage as never),
      prisma,
      storage,
    };
  }
  const job = (data: { lessonId: string; videoKey: string }) =>
    ({
      name: 'transcode_lesson',
      id: 'job1',
      data,
      attemptsMade: 0,
      opts: { attempts: 3 },
    }) as never;

  afterEach(() => jest.restoreAllMocks());

  it('skips a lesson whose video changed since the job was queued', async () => {
    const { p, storage } = processor('video/new.mp4');
    await expect(
      p.process(job({ lessonId: 'l1', videoKey: 'video/old.mp4' })),
    ).resolves.toEqual({ skipped: 'video changed' });
    expect(storage.downloadToFile).not.toHaveBeenCalled();
  });

  it('uploads every file and marks the lesson ready', async () => {
    const { p, prisma, storage } = processor('video/a.mp4');
    jest
      .spyOn(transcoder, 'transcodeToHls')
      .mockImplementation(async (_in, out) => {
        const fs = await import('fs/promises');
        await fs.mkdir(`${out}/v0`, { recursive: true });
        await fs.writeFile(`${out}/master.m3u8`, '#EXTM3U');
        await fs.writeFile(`${out}/v0/index.m3u8`, '#EXTM3U');
        await fs.writeFile(`${out}/poster.jpg`, 'x');
        return {
          files: ['master.m3u8', 'poster.jpg', 'v0/index.m3u8'],
          master: 'master.m3u8',
          poster: 'poster.jpg',
          durationS: 61,
          renditions: [],
        };
      });
    const r = await p.process(job({ lessonId: 'l1', videoKey: 'video/a.mp4' }));
    const prefix = hlsPrefix('l1', 'job1');
    expect(r).toEqual({ hlsKey: `${prefix}/master.m3u8` });
    expect(storage.uploadBuffer.mock.calls.map((c) => [c[2], c[3]])).toEqual([
      [`${prefix}/master.m3u8`, 'application/vnd.apple.mpegurl'],
      [`${prefix}/poster.jpg`, 'image/jpeg'],
      [`${prefix}/v0/index.m3u8`, 'application/vnd.apple.mpegurl'],
    ]);
    expect(
      prisma.courseLesson.updateMany.mock.calls.at(-1)[0].data,
    ).toMatchObject({
      transcode_status: 'ready',
      transcoded_from: 'video/a.mp4',
      duration_s: 61,
    });
    // The copy of the previous video is removed, the new one kept
    expect(storage.deletePrefix).toHaveBeenCalledWith('private', 'hls/l1/old/');
    expect(storage.deletePrefix).toHaveBeenCalledTimes(1);
  });

  it('marks the lesson failed after the last try, with the reason', async () => {
    const { p, prisma } = processor('video/a.mp4');
    jest
      .spyOn(transcoder, 'transcodeToHls')
      .mockRejectedValue(new Error('The file has no video stream'));
    const last = {
      name: 'transcode_lesson',
      id: 'j',
      data: { lessonId: 'l1', videoKey: 'video/a.mp4' },
      attemptsMade: 2,
      opts: { attempts: 3 },
    } as never;
    await expect(p.process(last)).rejects.toThrow('no video stream');
    expect(prisma.courseLesson.updateMany.mock.calls.at(-1)[0].data).toEqual({
      transcode_status: 'failed',
      transcode_error: 'The file has no video stream',
    });
  });
});
