import { BadRequestException } from '@nestjs/common';
import type { StorageBucket } from './storage.service';

/** Folders an object key may start with: `<folder>/<userId>/<time>-<name>`. */
export const UPLOAD_FOLDERS = [
  'thumbnail',
  'profile',
  'cover',
  'kyc',
  'pdf',
  'certificate',
  'resource',
  'material',
  'video',
] as const;
export type UploadFolder = (typeof UPLOAD_FOLDERS)[number];

/** Images only in the public bucket: nothing a browser would run (no HTML, SVG or scripts). */
const PUBLIC_FOLDERS: UploadFolder[] = ['thumbnail', 'profile', 'cover'];
const PUBLIC_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const PRIVATE_DOCUMENT_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
  'text/plain',
  'text/markdown',
  'image/jpeg',
  'image/png',
  'image/webp',
];

export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];

/** Throws 400 unless this bucket, folder and file type go together. */
export function checkUpload(
  bucket: StorageBucket,
  folder: UploadFolder,
  contentType: string,
): void {
  if (bucket === 'public') {
    if (!PUBLIC_FOLDERS.includes(folder)) {
      throw new BadRequestException(
        `The "${folder}" folder is private; use the private bucket.`,
      );
    }
    if (!PUBLIC_TYPES.includes(contentType)) {
      throw new BadRequestException(
        `contentType "${contentType}" is not allowed for the public bucket. Allowed: ${PUBLIC_TYPES.join(', ')}`,
      );
    }
    return;
  }
  const allowed = folder === 'video' ? VIDEO_TYPES : PRIVATE_DOCUMENT_TYPES;
  if (!allowed.includes(contentType)) {
    throw new BadRequestException(
      `contentType "${contentType}" is not allowed in the "${folder}" folder. Allowed: ${allowed.join(', ')}`,
    );
  }
}

/**
 * A key the caller may attach to their own record: one they uploaded themselves
 * (`<folder>/<their user id>/…`). Web addresses (http/https) are not keys and pass.
 */
export function isOwnUploadKey(
  key: string,
  userId: string,
  folders: readonly UploadFolder[],
): boolean {
  if (/^https?:\/\//i.test(key)) return true;
  if (key.includes('..')) return false;
  return folders.some((f) => key.startsWith(`${f}/${userId}/`));
}
