import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { join } from 'path';

/**
 * Turns an uploaded lesson video into HLS with several qualities (platform checklist part 17),
 * so a learner on a slow mobile connection gets a small stream and a fast one gets 720p, and
 * playback can start before the whole file has loaded.
 *
 * Runs ffmpeg and ffprobe from PATH (FFMPEG_PATH / FFPROBE_PATH to override), with arguments
 * passed as a list (never through a shell).
 */

export interface Rendition {
  height: number;
  /** Video bitrate, kbit/s */
  videoKbps: number;
  /** Audio bitrate, kbit/s */
  audioKbps: number;
}

/** The ladder. 240p stays watchable on 2G/3G; 720p is the most a lesson needs. */
export const LADDER: Rendition[] = [
  { height: 240, videoKbps: 300, audioKbps: 64 },
  { height: 360, videoKbps: 650, audioKbps: 96 },
  { height: 480, videoKbps: 1100, audioKbps: 96 },
  { height: 720, videoKbps: 2400, audioKbps: 128 },
];

/**
 * Audio only, for data-saver mode (phase D): a lesson costs about 0.36 MB a minute instead of
 * 2.7 MB at 240p. Added after the video qualities whenever the source has sound.
 */
export const AUDIO_ONLY_KBPS = 48;

/** Segment length, seconds: short enough to switch quality quickly on a changing connection. */
export const SEGMENT_SECONDS = 6;

export interface ProbeResult {
  width: number;
  height: number;
  durationS: number;
  hasAudio: boolean;
}

export interface TranscodeResult {
  /** File names in outDir, relative: master.m3u8, v0/index.m3u8, v0/seg_000.ts, poster.jpg */
  files: string[];
  master: string;
  poster: string | null;
  durationS: number;
  renditions: Rendition[];
}

function run(
  cmd: string,
  args: string[],
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d: Buffer) => {
      // Keep the end only: ffmpeg is chatty and the reason for a failure is at the end
      stderr = (stderr + d.toString()).slice(-4000);
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(
        new Error(`${cmd} timed out after ${Math.round(timeoutMs / 1000)}s`),
      );
    }, timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else
        reject(
          new Error(
            `${cmd} exited with ${code}: ${stderr.split('\n').slice(-4).join(' ').trim()}`,
          ),
        );
    });
  });
}

export async function probe(
  input: string,
  ffprobe = process.env.FFPROBE_PATH || 'ffprobe',
): Promise<ProbeResult> {
  const { stdout } = await run(
    ffprobe,
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      input,
    ],
    60_000,
  );
  const data = JSON.parse(stdout) as {
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      tags?: { rotate?: string };
      side_data_list?: Array<{ rotation?: number }>;
    }>;
    format?: { duration?: string };
  };
  const video = data.streams?.find((s) => s.codec_type === 'video');
  if (!video?.width || !video.height)
    throw new Error('The file has no video stream');
  const rotation = Math.abs(
    Number(
      video.tags?.rotate ??
        video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ??
        0,
    ),
  );
  const turned = rotation === 90 || rotation === 270;
  return {
    width: turned ? video.height : video.width,
    height: turned ? video.width : video.height,
    durationS: Math.round(Number(data.format?.duration ?? 0)),
    hasAudio: !!data.streams?.some((s) => s.codec_type === 'audio'),
  };
}

/** The renditions worth making for a source: never larger than the source, at least one. */
export function ladderFor(sourceHeight: number): Rendition[] {
  const fitting = LADDER.filter((r) => r.height <= sourceHeight + 8);
  return fitting.length > 0 ? fitting : [LADDER[0]];
}

/** ffmpeg arguments for one pass that writes every rendition and a master playlist. */
export function ffmpegArgs(
  input: string,
  outDir: string,
  source: ProbeResult,
  renditions: Rendition[],
): string[] {
  const n = renditions.length;
  const split = `[0:v]split=${n}${renditions.map((_, i) => `[v${i}]`).join('')}`;
  const scales = renditions.map(
    (r, i) =>
      `[v${i}]scale=-2:${r.height}:flags=lanczos,format=yuv420p[v${i}out]`,
  );
  const args = [
    '-hide_banner',
    '-y',
    '-i',
    input,
    '-filter_complex',
    [split, ...scales].join(';'),
  ];
  renditions.forEach((r, i) => {
    args.push(
      '-map',
      `[v${i}out]`,
      `-c:v:${i}`,
      'libx264',
      `-b:v:${i}`,
      `${r.videoKbps}k`,
      `-maxrate:v:${i}`,
      `${Math.round(r.videoKbps * 1.07)}k`,
      `-bufsize:v:${i}`,
      `${r.videoKbps * 2}k`,
    );
    if (source.hasAudio) {
      args.push(
        '-map',
        'a:0',
        `-c:a:${i}`,
        'aac',
        `-b:a:${i}`,
        `${r.audioKbps}k`,
        '-ac',
        '2',
      );
    }
  });
  if (source.hasAudio) {
    args.push(
      '-map',
      'a:0',
      `-c:a:${n}`,
      'aac',
      `-b:a:${n}`,
      `${AUDIO_ONLY_KBPS}k`,
    );
  }
  args.push(
    '-preset',
    'veryfast',
    '-profile:v',
    'main',
    // A keyframe at every segment start, so every quality switches cleanly
    '-g',
    String(SEGMENT_SECONDS * 30),
    '-keyint_min',
    String(SEGMENT_SECONDS * 30),
    '-sc_threshold',
    '0',
    '-force_key_frames',
    `expr:gte(t,n_forced*${SEGMENT_SECONDS})`,
    '-f',
    'hls',
    '-hls_time',
    String(SEGMENT_SECONDS),
    '-hls_playlist_type',
    'vod',
    '-hls_flags',
    'independent_segments',
    '-hls_segment_filename',
    join(outDir, 'v%v', 'seg_%03d.ts'),
    '-master_pl_name',
    'master.m3u8',
    '-var_stream_map',
    [
      ...renditions.map((_, i) =>
        source.hasAudio ? `v:${i},a:${i}` : `v:${i}`,
      ),
      ...(source.hasAudio ? [`a:${n}`] : []),
    ].join(' '),
    join(outDir, 'v%v', 'index.m3u8'),
  );
  return args;
}

async function listFiles(dir: string, prefix = ''): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const out: string[] = [];
  for (const e of entries) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...(await listFiles(join(dir, e.name), rel)));
    else out.push(rel);
  }
  return out.sort();
}

/** Transcodes input into outDir. Time limit: four times the video's length plus ten minutes. */
export async function transcodeToHls(
  input: string,
  outDir: string,
  opts: { ffmpeg?: string; ffprobe?: string } = {},
): Promise<TranscodeResult> {
  const ffmpeg = opts.ffmpeg || process.env.FFMPEG_PATH || 'ffmpeg';
  const source = await probe(input, opts.ffprobe);
  const renditions = ladderFor(source.height);
  await fs.mkdir(outDir, { recursive: true });
  for (let i = 0; i < renditions.length; i++)
    await fs.mkdir(join(outDir, `v${i}`), { recursive: true });
  const limit = (source.durationS * 4 + 600) * 1000;
  await run(ffmpeg, ffmpegArgs(input, outDir, source, renditions), limit);

  // A poster frame a tenth of the way in (not the black first frame)
  let poster: string | null = 'poster.jpg';
  try {
    await run(
      ffmpeg,
      [
        '-hide_banner',
        '-y',
        '-ss',
        String(Math.max(1, Math.round(source.durationS / 10))),
        '-i',
        input,
        '-frames:v',
        '1',
        '-vf',
        'scale=-2:720',
        '-q:v',
        '4',
        join(outDir, 'poster.jpg'),
      ],
      120_000,
    );
  } catch {
    poster = null;
  }
  return {
    files: await listFiles(outDir),
    master: 'master.m3u8',
    poster,
    durationS: source.durationS,
    renditions,
  };
}

/** Content type of an HLS output file. */
export function contentTypeFor(name: string): string {
  if (name.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (name.endsWith('.ts')) return 'video/mp2t';
  if (name.endsWith('.jpg')) return 'image/jpeg';
  return 'application/octet-stream';
}
