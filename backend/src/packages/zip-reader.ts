import { Readable } from 'stream';
import * as yauzl from 'yauzl';

/** Limits for an uploaded course package (phase 5, I-03). */
export const ZIP_LIMITS = {
  maxEntries: 5000,
  maxTotalBytes: 2 * 1024 * 1024 * 1024,
  maxEntryBytes: 1024 * 1024 * 1024,
  maxManifestBytes: 4 * 1024 * 1024,
  maxPathLength: 512,
};

export class PackageError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface ZipFileInfo {
  path: string;
  size: number;
}

export interface ZipListing {
  files: ZipFileInfo[];
  totalBytes: number;
  /** Small text files read during the listing, by path (the manifests). */
  texts: Map<string, string>;
}

const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;

/**
 * A safe relative path inside the package, or null. Refuses absolute paths, drive letters,
 * backslashes, `..` and `.` segments, control characters and over-long names.
 */
export function safeEntryPath(raw: string): string | null {
  if (!raw || raw.length > ZIP_LIMITS.maxPathLength) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return null;
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) return null;
  const parts = raw.split('/');
  const isDir = raw.endsWith('/');
  const segments = isDir ? parts.slice(0, -1) : parts;
  if (segments.length === 0) return null;
  for (const s of segments) {
    if (s === '' || s === '.' || s === '..') return null;
  }
  return segments.join('/') + (isDir ? '/' : '');
}

function open(zipPath: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(
      zipPath,
      {
        lazyEntries: true,
        autoClose: false,
        validateEntrySizes: true,
        strictFileNames: true,
      },
      (err, zip) =>
        err || !zip ? reject(err ?? new Error('zip')) : resolve(zip),
    );
  });
}

function readStream(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Readable> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) =>
      err || !stream ? reject(err ?? new Error('stream')) : resolve(stream),
    );
  });
}

async function readAll(stream: Readable, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += (chunk as Buffer).length;
    if (size > max) {
      stream.destroy();
      throw new PackageError(
        'MANIFEST_TOO_LARGE',
        'The manifest file is too large.',
      );
    }
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Walks every entry once, checking it, and calls `onFile` for each file in order. */
async function walk(
  zipPath: string,
  onFile: (
    zip: yauzl.ZipFile,
    entry: yauzl.Entry,
    path: string,
  ) => Promise<void>,
): Promise<void> {
  let zip: yauzl.ZipFile;
  try {
    zip = await open(zipPath);
  } catch (err) {
    throw new PackageError(
      'BAD_ZIP',
      `The file is not a readable zip: ${(err as Error).message}`,
    );
  }
  try {
    if (zip.entryCount > ZIP_LIMITS.maxEntries) {
      throw new PackageError(
        'TOO_MANY_FILES',
        `The package has ${zip.entryCount} entries; the limit is ${ZIP_LIMITS.maxEntries}.`,
      );
    }
    await new Promise<void>((resolve, reject) => {
      const fail = (err: unknown) =>
        reject(err instanceof Error ? err : new Error(String(err)));
      zip.on('error', (err) =>
        fail(
          new PackageError(
            'BAD_ZIP',
            `The zip is damaged: ${(err as Error).message}`,
          ),
        ),
      );
      zip.on('end', () => resolve());
      zip.on('entry', (entry: yauzl.Entry) => {
        void (async () => {
          const path = safeEntryPath(entry.fileName);
          if (!path) {
            throw new PackageError(
              'UNSAFE_PATH',
              `The package has an unsafe file name: ${entry.fileName.slice(0, 120)}`,
            );
          }
          const mode = (entry.externalFileAttributes >>> 16) & S_IFMT;
          if (mode === S_IFLNK) {
            throw new PackageError(
              'LINK_NOT_ALLOWED',
              `Links are not allowed in packages: ${path}`,
            );
          }
          if (entry.isEncrypted()) {
            throw new PackageError(
              'ENCRYPTED',
              'Password-protected zips are not supported.',
            );
          }
          if (!path.endsWith('/')) await onFile(zip, entry, path);
          zip.readEntry();
        })().catch(fail);
      });
      zip.readEntry();
    });
  } finally {
    zip.close();
  }
}

/**
 * First pass: lists the files and checks every limit before anything is stored, and reads the
 * named small text files (manifests). Duplicate names, also differing only in case, are refused,
 * because object storage and browsers would disagree on which one is served.
 */
export async function listZip(
  zipPath: string,
  readTexts: string[] | ((path: string) => boolean),
  opts: { maxTotalBytes?: number } = {},
): Promise<ZipListing> {
  const files: ZipFileInfo[] = [];
  const seen = new Set<string>();
  const texts = new Map<string, string>();
  const names = Array.isArray(readTexts)
    ? new Set(readTexts.map((t) => t.toLowerCase()))
    : null;
  const wants = (path: string) =>
    names
      ? names.has(path.toLowerCase())
      : (readTexts as (p: string) => boolean)(path);
  const maxTotal = Math.min(
    opts.maxTotalBytes ?? ZIP_LIMITS.maxTotalBytes,
    ZIP_LIMITS.maxTotalBytes,
  );
  let totalBytes = 0;
  await walk(zipPath, async (zip, entry, path) => {
    const key = path.toLowerCase();
    if (seen.has(key)) {
      throw new PackageError(
        'DUPLICATE_FILE',
        `The package lists ${path} twice.`,
      );
    }
    seen.add(key);
    if (entry.uncompressedSize > ZIP_LIMITS.maxEntryBytes) {
      throw new PackageError('FILE_TOO_LARGE', `${path} is larger than 1 GB.`);
    }
    totalBytes += entry.uncompressedSize;
    if (totalBytes > maxTotal) {
      throw new PackageError(
        'PACKAGE_TOO_LARGE',
        `The package unpacks to more than ${Math.round(maxTotal / 1024 / 1024)} MB.`,
      );
    }
    files.push({ path, size: entry.uncompressedSize });
    if (wants(path)) {
      const buf = await readAll(
        await readStream(zip, entry),
        ZIP_LIMITS.maxManifestBytes,
      );
      texts.set(path, buf.toString('utf8'));
    }
  });
  return { files, totalBytes, texts };
}

/** Second pass: streams every file to `store`, one at a time. */
export async function extractZip(
  zipPath: string,
  store: (path: string, body: Readable, size: number) => Promise<void>,
): Promise<void> {
  await walk(zipPath, async (zip, entry, path) => {
    await store(path, await readStream(zip, entry), entry.uncompressedSize);
  });
}
