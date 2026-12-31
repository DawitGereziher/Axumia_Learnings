import { spawnSync } from 'child_process';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { saverMaster } from './hls.controller';
import {
  contentTypeFor,
  ffmpegArgs,
  ladderFor,
  transcodeToHls,
} from './video-transcoder';

const hasFfmpeg =
  spawnSync('ffmpeg', ['-version']).status === 0 &&
  spawnSync('ffprobe', ['-version']).status === 0;

describe('video transcoder (part 17)', () => {
  it('never makes a quality larger than the source', () => {
    expect(ladderFor(1080).map((r) => r.height)).toEqual([240, 360, 480, 720]);
    expect(ladderFor(480).map((r) => r.height)).toEqual([240, 360, 480]);
    expect(ladderFor(200).map((r) => r.height)).toEqual([240]);
  });

  it('passes ffmpeg its arguments as a list, with one stream per quality', () => {
    const args = ffmpegArgs(
      '/in/a b;rm -rf.mp4',
      '/out',
      { width: 1280, height: 720, durationS: 60, hasAudio: true },
      ladderFor(720),
    );
    expect(args[args.indexOf('-i') + 1]).toBe('/in/a b;rm -rf.mp4');
    expect(args[args.indexOf('-var_stream_map') + 1]).toBe(
      'v:0,a:0 v:1,a:1 v:2,a:2 v:3,a:3 a:4',
    );
    const silent = ffmpegArgs(
      'in',
      '/out',
      { width: 640, height: 360, durationS: 60, hasAudio: false },
      ladderFor(360),
    );
    expect(silent[silent.indexOf('-var_stream_map') + 1]).toBe('v:0 v:1');
    expect(silent).not.toContain('a:0');
  });

  it('labels playlists and segments', () => {
    expect(contentTypeFor('master.m3u8')).toBe('application/vnd.apple.mpegurl');
    expect(contentTypeFor('v0/seg_001.ts')).toBe('video/mp2t');
  });

  (hasFfmpeg ? it : it.skip)(
    'turns a 720p video into HLS in four qualities with a poster',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'hls-'));
      try {
        const input = join(dir, 'in.mp4');
        const made = spawnSync('ffmpeg', [
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          'testsrc=size=1280x720:rate=30',
          '-f',
          'lavfi',
          '-i',
          'sine=frequency=440',
          '-t',
          '13',
          '-c:v',
          'libx264',
          '-c:a',
          'aac',
          '-shortest',
          input,
        ]);
        expect(made.status).toBe(0);
        const out = join(dir, 'out');
        const result = await transcodeToHls(input, out);
        expect(result.renditions.map((r) => r.height)).toEqual([
          240, 360, 480, 720,
        ]);
        expect(result.durationS).toBeGreaterThanOrEqual(12);
        expect(result.poster).toBe('poster.jpg');
        const master = readFileSync(join(out, 'master.m3u8'), 'utf8');
        expect(master).toContain('#EXT-X-STREAM-INF');
        expect(master).toContain('v0/index.m3u8');
        expect(master).toContain('RESOLUTION=1280x720');
        const v0 = readFileSync(join(out, 'v0', 'index.m3u8'), 'utf8');
        expect(v0).toContain('#EXT-X-PLAYLIST-TYPE:VOD');
        expect(v0).toContain('seg_000.ts');
        expect(result.files).toContain('v3/seg_000.ts');
        // Data saver (phase D): an audio-only quality after the four video ones
        expect(result.files).toContain('v4/seg_000.ts');
        const low = saverMaster(master, 'low');
        expect(low).toContain('v0/index.m3u8');
        expect(low).not.toContain('v1/index.m3u8');
        const audio = saverMaster(master, 'audio');
        expect(audio).toContain('v4/index.m3u8');
        expect(audio).not.toContain('v0/index.m3u8');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
