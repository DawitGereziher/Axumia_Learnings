import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream, createWriteStream, promises as fs } from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve, sep } from 'path';
import type { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { StorageService } from '../storage/storage.service';

export interface StoredFile {
  body: Readable;
  /** Bytes in this response. */
  size: number;
  /** Set for a partial response. */
  contentRange?: string;
}

/**
 * Where package files live: the private R2 bucket under `packages/<id>/`, or, in development
 * without R2, a local folder. Production refuses to store packages without R2.
 */
@Injectable()
export class PackageStoreService {
  private readonly logger = new Logger(PackageStoreService.name);
  private readonly localRoot: string;

  constructor(
    private readonly storage: StorageService,
    private readonly config: ConfigService,
  ) {
    this.localRoot = resolve(
      config.get<string>('PACKAGE_LOCAL_DIR') ||
        join(tmpdir(), 'axumia-packages'),
    );
  }

  private get useR2(): boolean {
    if (this.storage.configured('private')) return true;
    if (this.config.get<string>('NODE_ENV') === 'production') {
      throw new ServiceUnavailableException({
        code: 'PACKAGE_STORAGE_UNAVAILABLE',
        message: 'Package storage is not configured.',
      });
    }
    return false;
  }

  prefix(packageId: string): string {
    return `packages/${packageId}/`;
  }

  private localPath(key: string): string {
    const full = resolve(this.localRoot, key);
    if (!full.startsWith(this.localRoot + sep))
      throw new Error('path outside the package store');
    return full;
  }

  async put(
    key: string,
    body: Readable,
    size: number,
    contentType: string,
  ): Promise<void> {
    if (this.useR2) {
      await this.storage.uploadStream('private', key, body, size, contentType);
      return;
    }
    const full = this.localPath(key);
    await fs.mkdir(dirname(full), { recursive: true });
    await pipeline(body, createWriteStream(full));
  }

  /** The file, or a single `bytes=a-b` range of it; null when missing. */
  async get(key: string, range?: string): Promise<StoredFile | null> {
    if (this.useR2) {
      const out = await this.storage.getObjectStream('private', key, range);
      return out
        ? { body: out.body, size: out.size, contentRange: out.contentRange }
        : null;
    }
    const full = this.localPath(key);
    let total: number;
    try {
      const stat = await fs.stat(full);
      if (!stat.isFile()) return null;
      total = stat.size;
    } catch {
      return null;
    }
    const r = parseRange(range, total);
    if (r) {
      return {
        body: createReadStream(full, { start: r.start, end: r.end }),
        size: r.end - r.start + 1,
        contentRange: `bytes ${r.start}-${r.end}/${total}`,
      };
    }
    return { body: createReadStream(full), size: total };
  }

  async removePrefix(prefix: string): Promise<void> {
    try {
      if (this.useR2) await this.storage.deletePrefix('private', prefix);
      else
        await fs.rm(this.localPath(prefix), { recursive: true, force: true });
    } catch (err) {
      this.logger.error(
        `Could not delete ${prefix}: ${(err as Error).message}`,
      );
    }
  }
}

/** One `bytes=a-b`, `bytes=a-` or `bytes=-n` range within the file, or null. */
export function parseRange(
  header: string | undefined,
  total: number,
): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (!m || total === 0 || (m[1] === '' && m[2] === '')) return null;
  let start: number;
  let end: number;
  if (m[1] === '') {
    start = Math.max(total - Number(m[2]), 0);
    end = total - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1);
  }
  return start <= end && start < total ? { start, end } : null;
}
