import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import type { Readable } from 'stream';
import { createWriteStream } from 'fs';
import { pipeline } from 'stream/promises';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export type StorageBucket = 'public' | 'private';

/**
 * StorageService — Cloudflare R2 object storage (S3-compatible).
 *
 * Two separate clients / buckets:
 *  - publicClient  → axumia-public  (thumbnails, profile photos, cover images)
 *  - privateClient → axumia-private (KYC docs, lesson PDFs, certificates)
 *
 * Public files are served directly via R2's public domain (no signed URL needed).
 * Private files always use short-lived signed GET URLs — never expose raw keys.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);

  private publicClient: S3Client;
  private privateClient: S3Client;
  private publicBucket: string;
  private privateBucket: string;
  private r2Endpoint: string;
  private signedUrlExpiry: number;

  constructor(private config: ConfigService) {
    this.r2Endpoint = config.get('R2_ENDPOINT') || '';
    this.publicBucket = config.get('R2_PUBLIC_BUCKET') || 'axumia-public';
    this.privateBucket = config.get('R2_PRIVATE_BUCKET') || 'axumia-private';
    this.signedUrlExpiry = parseInt(
      config.get('R2_SIGNED_URL_EXPIRY_SECONDS') || '3600',
      10,
    );

    // Public bucket client
    this.publicClient = new S3Client({
      region: 'auto',
      endpoint: this.r2Endpoint,
      credentials: {
        accessKeyId: config.get('R2_PUBLIC_ACCESS_KEY_ID') || '',
        secretAccessKey: config.get('R2_PUBLIC_SECRET_ACCESS_KEY') || '',
      },
    });

    // Private bucket client
    this.privateClient = new S3Client({
      region: 'auto',
      endpoint: this.r2Endpoint,
      credentials: {
        accessKeyId: config.get('R2_PRIVATE_ACCESS_KEY_ID') || '',
        secretAccessKey: config.get('R2_PRIVATE_SECRET_ACCESS_KEY') || '',
      },
    });
  }

  // ─── Internal helpers ───────────────────────────────────────────────────────

  private getClient(bucket: StorageBucket): S3Client {
    return bucket === 'public' ? this.publicClient : this.privateClient;
  }

  private getBucketName(bucket: StorageBucket): string {
    return bucket === 'public' ? this.publicBucket : this.privateBucket;
  }

  private isConfigured(bucket: StorageBucket): boolean {
    if (bucket === 'public') {
      return !!(
        this.config.get('R2_PUBLIC_ACCESS_KEY_ID') &&
        this.config.get('R2_PUBLIC_SECRET_ACCESS_KEY') &&
        this.r2Endpoint
      );
    }
    return !!(
      this.config.get('R2_PRIVATE_ACCESS_KEY_ID') &&
      this.config.get('R2_PRIVATE_SECRET_ACCESS_KEY') &&
      this.r2Endpoint
    );
  }

  // ─── Key builder ────────────────────────────────────────────────────────────

  /**
   * Build a consistent R2 object key.
   * Examples:
   *   buildKey('thumbnail', 'course-id', 'image.jpg') → 'thumbnail/course-id/image.jpg'
   *   buildKey('kyc', 'user-id', 'passport.pdf')      → 'kyc/user-id/passport.pdf'
   */
  buildKey(
    type:
      | 'thumbnail'
      | 'profile'
      | 'cover'
      | 'kyc'
      | 'pdf'
      | 'certificate'
      | 'resource',
    ...parts: string[]
  ): string {
    return `${type}/${parts.join('/')}`;
  }

  // ─── Pre-signed upload URL (browser uploads directly to R2) ─────────────────

  /**
   * Returns a pre-signed PUT URL so the frontend can upload a file
   * directly to R2 without routing the bytes through your server.
   * Valid for 10 minutes.
   */
  async getUploadUrl(
    bucket: StorageBucket,
    key: string,
    contentType: string,
  ): Promise<string> {
    if (!this.isConfigured(bucket)) {
      this.logger.warn(
        `[StorageService] R2 ${bucket} bucket not configured — generating simulated pre-signed URL`,
      );
      return `https://upload.r2.cloudflarestorage.com/${this.getBucketName(bucket)}/${key}?X-Amz-Expires=600`;
    }

    const command = new PutObjectCommand({
      Bucket: this.getBucketName(bucket),
      Key: key,
      ContentType: contentType,
    });

    return getSignedUrl(this.getClient(bucket), command, { expiresIn: 600 });
  }

  // ─── Direct Buffer Upload (server-generated files e.g. Certificates) ───────

  /**
   * Upload a Buffer directly from the backend server to R2.
   * Useful for server-side PDF certificates or generated documents.
   */
  async uploadBuffer(
    buffer: Buffer,
    bucket: StorageBucket,
    key: string,
    contentType = 'application/octet-stream',
  ): Promise<void> {
    if (!this.isConfigured(bucket)) {
      this.logger.warn(
        `[StorageService] R2 ${bucket} bucket not configured — skipping direct upload`,
      );
      return;
    }

    const command = new PutObjectCommand({
      Bucket: this.getBucketName(bucket),
      Key: key,
      Body: buffer,
      ContentType: contentType,
    });

    await this.getClient(bucket).send(command);
    this.logger.log(
      `[StorageService] Direct buffer uploaded to ${bucket}/${key}`,
    );
  }

  // ─── Signed GET URL (private content delivery) ──────────────────────────────

  /**
   * Returns a short-lived signed GET URL for private content.
   * Only use this for the PRIVATE bucket. Public files use getPublicUrl().
   */
  async getSignedUrl(key: string, expiresIn?: number): Promise<string> {
    if (!this.isConfigured('private')) {
      const isProd = this.config.get('NODE_ENV') === 'production';
      if (isProd && this.r2Endpoint) {
        this.logger.error(
          `[StorageService] CRITICAL: R2 private bucket not configured in production. Cannot serve ${key}`,
        );
        throw new ServiceUnavailableException(
          'Private content storage is currently unavailable',
        );
      }
      this.logger.warn(
        `[StorageService] R2 private bucket not configured — returning dev preview for ${key}`,
      );
      return 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
    }

    const command = new GetObjectCommand({
      Bucket: this.privateBucket,
      Key: key,
    });

    return getSignedUrl(this.privateClient, command, {
      expiresIn: expiresIn ?? this.signedUrlExpiry,
    });
  }

  /** Whether the private bucket is set up (video transcoding needs it). */
  privateStorageReady(): boolean {
    return this.isConfigured('private');
  }

  /** A small private object as text, such as an HLS playlist (part 17). */
  async getPrivateText(key: string): Promise<string> {
    if (!this.isConfigured('private')) {
      throw new ServiceUnavailableException(
        'Private storage is not configured',
      );
    }
    const res = await this.privateClient.send(
      new GetObjectCommand({ Bucket: this.privateBucket, Key: key }),
    );
    if (!res.Body) throw new Error(`Empty object: ${key}`);
    return (
      res.Body as { transformToString(): Promise<string> }
    ).transformToString();
  }

  /** Streams a private object to a local file (video transcoding, part 17). */
  async downloadToFile(key: string, path: string): Promise<void> {
    if (!this.isConfigured('private')) {
      throw new ServiceUnavailableException(
        'Private storage is not configured',
      );
    }
    const res = await this.privateClient.send(
      new GetObjectCommand({ Bucket: this.privateBucket, Key: key }),
    );
    if (!res.Body) throw new Error(`Empty object: ${key}`);
    await pipeline(res.Body as Readable, createWriteStream(path));
  }

  // ─── Public URL (no signing needed for public bucket) ───────────────────────

  /**
   * Returns the direct public URL for a file in the public bucket.
   * Requires the bucket to have public access enabled in R2 dashboard.
   * Format: https://<bucket>.<account>.r2.dev/<key>
   * OR use a custom domain if you've configured one in R2.
   */
  getPublicUrl(key: string): string {
    const publicDomain = this.config.get('R2_PUBLIC_DOMAIN');
    if (publicDomain) {
      return `${publicDomain}/${key}`;
    }
    // Fallback: derive from endpoint
    // endpoint = https://ACCOUNT_ID.r2.cloudflarestorage.com
    // public url = https://pub-HASH.r2.dev/key (set R2_PUBLIC_DOMAIN manually)
    this.logger.warn(
      '[StorageService] R2_PUBLIC_DOMAIN not set — returning raw key as URL placeholder',
    );
    return key;
  }

  // ─── Streams (course packages, phase 5) ─────────────────────────────────────

  /** True when the bucket has credentials and an endpoint. */
  configured(bucket: StorageBucket): boolean {
    return this.isConfigured(bucket);
  }

  /** Streams a body of known size to the bucket. */
  async uploadStream(
    bucket: StorageBucket,
    key: string,
    body: Readable,
    size: number,
    contentType: string,
  ): Promise<void> {
    await this.getClient(bucket).send(
      new PutObjectCommand({
        Bucket: this.getBucketName(bucket),
        Key: key,
        Body: body,
        ContentLength: size,
        ContentType: contentType,
      }),
    );
  }

  /** Reads an object, or a byte range of it; null when it does not exist. */
  async getObjectStream(
    bucket: StorageBucket,
    key: string,
    range?: string,
  ): Promise<{
    body: Readable;
    size: number;
    contentRange?: string;
    etag?: string;
  } | null> {
    try {
      const out = await this.getClient(bucket).send(
        new GetObjectCommand({
          Bucket: this.getBucketName(bucket),
          Key: key,
          Range: range,
        }),
      );
      if (!out.Body) return null;
      return {
        body: out.Body as Readable,
        size: Number(out.ContentLength ?? 0),
        contentRange: out.ContentRange,
        etag: out.ETag,
      };
    } catch (err) {
      const name = (err as { name?: string }).name;
      if (name === 'NoSuchKey' || name === 'NotFound') return null;
      throw err;
    }
  }

  /** Deletes every object under a prefix, 1,000 at a time. */
  async deletePrefix(bucket: StorageBucket, prefix: string): Promise<void> {
    if (!prefix.endsWith('/')) throw new Error('prefix must end with /');
    const client = this.getClient(bucket);
    const Bucket = this.getBucketName(bucket);
    let token: string | undefined;
    do {
      const page = await client.send(
        new ListObjectsV2Command({
          Bucket,
          Prefix: prefix,
          ContinuationToken: token,
        }),
      );
      const keys = (page.Contents ?? [])
        .map((o) => o.Key)
        .filter((k): k is string => !!k);
      if (keys.length) {
        await client.send(
          new DeleteObjectsCommand({
            Bucket,
            Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
          }),
        );
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }

  // ─── Delete ─────────────────────────────────────────────────────────────────

  /**
   * Delete an object from either bucket (e.g. when a course or user is deleted).
   */
  async deleteObject(bucket: StorageBucket, key: string): Promise<void> {
    try {
      await this.getClient(bucket).send(
        new DeleteObjectCommand({
          Bucket: this.getBucketName(bucket),
          Key: key,
        }),
      );
      this.logger.log(`[StorageService] Deleted ${bucket}/${key}`);
    } catch (err) {
      this.logger.error(
        `[StorageService] Failed to delete ${bucket}/${key}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
