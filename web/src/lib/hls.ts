// lib/hls.ts — plays an HLS lesson video in a <video> element (checklist part 17).
// Safari and iOS play HLS themselves; other browsers use hls.js, loaded only when needed.

export function isHls(url: string): boolean {
  return /\.m3u8(\?|$)/.test(url);
}

/** Attaches url to the video. Returns a function that detaches it. */
export async function attachHls(video: HTMLVideoElement, url: string): Promise<() => void> {
  if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = url;
    return () => {
      video.removeAttribute('src');
      video.load();
    };
  }
  const { default: Hls } = await import('hls.js');
  if (!Hls.isSupported()) {
    video.src = url;
    return () => video.removeAttribute('src');
  }
  const hls = new Hls({
    // Start low so playback begins quickly on a slow connection, then step up
    startLevel: 0,
    capLevelToPlayerSize: true,
    maxBufferLength: 30,
  });
  hls.on(Hls.Events.ERROR, (_e, data) => {
    if (!data.fatal) return;
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
    else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
    else hls.destroy();
  });
  hls.loadSource(url);
  hls.attachMedia(video);
  return () => hls.destroy();
}
