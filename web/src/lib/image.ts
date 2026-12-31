// lib/image.ts — prepares a photo in the browser before it is uploaded (checklist part 12).
//
// The photo is cropped to the shape it is shown in (centre crop), made no larger than it is
// shown, and saved again as WebP (or JPEG). Saving it again drops the camera's metadata, which
// can include where the photo was taken, and turns a 6 MB phone photo into a few hundred KB.

export type ImageShape = '1:1' | '3:1' | '16:9';

/** Largest size each shape is shown at, in pixels. */
const MAX: Record<ImageShape, [number, number]> = {
  '1:1': [512, 512],
  '3:1': [1500, 500],
  '16:9': [1280, 720],
};

export const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

export class ImageError extends Error {
  constructor(public readonly code: 'not_image' | 'too_large' | 'unreadable') {
    super(code);
  }
}

/** The centre part of a w × h picture that has the given width/height ratio. */
export function centreCrop(w: number, h: number, ratio: number) {
  if (w / h > ratio) {
    const cw = Math.round(h * ratio);
    return { sx: Math.round((w - cw) / 2), sy: 0, sw: cw, sh: h };
  }
  const ch = Math.round(w / ratio);
  return { sx: 0, sy: Math.round((h - ch) / 2), sw: w, sh: ch };
}

async function load(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    // Honours the photo's EXIF rotation, so phone photos aren't sideways
    return createImageBitmap(file, { imageOrientation: 'from-image' });
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Crops, resizes and re-encodes a picked photo. GIFs and SVGs are refused. */
export async function prepareImage(file: File, shape: ImageShape): Promise<File> {
  if (!/^image\/(jpeg|png|webp|heic|heif|avif)$/i.test(file.type)) throw new ImageError('not_image');
  if (file.size > MAX_SOURCE_BYTES) throw new ImageError('too_large');
  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await load(file);
  } catch {
    throw new ImageError('unreadable');
  }
  const [maxW, maxH] = MAX[shape];
  const { sx, sy, sw, sh } = centreCrop(source.width, source.height, maxW / maxH);
  const scale = Math.min(1, maxW / sw);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ImageError('unreadable');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  if ('close' in source) source.close();

  const webp = await toBlob(canvas, 'image/webp', 0.88);
  const blob = webp && webp.type === 'image/webp' ? webp : await toBlob(canvas, 'image/jpeg', 0.88);
  if (!blob) throw new ImageError('unreadable');
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  const base = file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'photo';
  return new File([blob], `${base}.${ext}`, { type: blob.type });
}
