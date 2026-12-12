import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  MediaAccessLevel,
  MediaBucket,
} from '../../../generated/prisma/client.js';
import {
  CopyObjectInput,
  CreateUploadUrlInput,
  ObjectHead,
  PutObjectInput,
  StorageDriverClient,
  UploadUrlResult,
} from './storage-driver.interface';

const SIGNED_GET_EXPIRES_SECONDS = 60 * 15;
/** Cloudflare accepts at most 30 URLs per purge request on non-Enterprise plans. */
const CDN_PURGE_BATCH_SIZE = 30;

@Injectable()
export class R2StorageDriver implements StorageDriverClient {
  private readonly logger = new Logger(R2StorageDriver.name);
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly privateBucket: string | undefined;
  private readonly publicBaseUrl: string;
  private readonly cdnZoneId: string | undefined;
  private readonly cdnApiToken: string | undefined;

  constructor(private readonly config: ConfigService) {
    const endpoint =
      this.config.get<string>('R2_ENDPOINT') ??
      `https://${this.config.getOrThrow<string>('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`;

    this.bucket = this.config.getOrThrow<string>('R2_BUCKET');
    // Optional so existing deploys boot before the private bucket exists;
    // private-bucket operations fail loudly until it is configured.
    this.privateBucket = this.config.get<string>('R2_PRIVATE_BUCKET');
    this.publicBaseUrl = this.config.getOrThrow<string>('R2_PUBLIC_BASE_URL');
    this.cdnZoneId = this.config.get<string>('CLOUDFLARE_ZONE_ID');
    this.cdnApiToken = this.config.get<string>('CLOUDFLARE_API_TOKEN');
    this.client = new S3Client({
      region: this.config.get<string>('R2_REGION', 'auto'),
      endpoint,
      credentials: {
        accessKeyId: this.config.getOrThrow<string>('R2_ACCESS_KEY_ID'),
        secretAccessKey: this.config.getOrThrow<string>('R2_SECRET_ACCESS_KEY'),
      },
    });
  }

  async putObject(input: PutObjectInput) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucketName(input.bucket),
        Key: input.key,
        Body: input.buffer,
        ContentType: input.mimeType,
        CacheControl: input.cacheControl,
      }),
    );
  }

  async getObject(key: string, bucket: MediaBucket = MediaBucket.PUBLIC) {
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucketName(bucket), Key: key }),
    );
    const bytes = await response.Body?.transformToByteArray();
    return Buffer.from(bytes ?? []);
  }

  async getObjectRange(
    key: string,
    bucket: MediaBucket,
    start: number,
    endInclusive: number,
  ) {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucketName(bucket),
        Key: key,
        Range: `bytes=${start}-${endInclusive}`,
      }),
    );
    const bytes = await response.Body?.transformToByteArray();
    return Buffer.from(bytes ?? []);
  }

  async headObject(
    key: string,
    bucket: MediaBucket,
  ): Promise<ObjectHead | null> {
    try {
      const response = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucketName(bucket), Key: key }),
      );
      return {
        sizeBytes: response.ContentLength ?? 0,
        mimeType: response.ContentType ?? null,
      };
    } catch (error) {
      if (this.isNotFound(error)) {
        return null;
      }
      throw error;
    }
  }

  async copyObject(input: CopyObjectInput) {
    const fromBucket = this.bucketName(input.fromBucket);
    const toBucket = this.bucketName(input.toBucket);
    const copySource = `${fromBucket}/${this.encodeKey(input.key)}`;

    if (!input.cacheControl) {
      await this.client.send(
        new CopyObjectCommand({
          Bucket: toBucket,
          Key: input.key,
          CopySource: copySource,
        }),
      );
      return;
    }

    // Replacing metadata drops the original Content-Type unless it is resent.
    const head = await this.headObject(input.key, input.fromBucket);
    await this.client.send(
      new CopyObjectCommand({
        Bucket: toBucket,
        Key: input.key,
        CopySource: copySource,
        MetadataDirective: 'REPLACE',
        ContentType: head?.mimeType ?? undefined,
        CacheControl: input.cacheControl,
      }),
    );
  }

  async deleteObject(key: string, bucket: MediaBucket = MediaBucket.PUBLIC) {
    // S3/R2 DeleteObject succeeds for missing keys.
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucketName(bucket), Key: key }),
    );
  }

  async getUrl(
    key: string,
    accessLevel: MediaAccessLevel,
    bucket: MediaBucket = MediaBucket.PUBLIC,
  ) {
    if (
      bucket === MediaBucket.PRIVATE ||
      accessLevel === MediaAccessLevel.SIGNED
    ) {
      return getSignedUrl(
        this.client,
        new GetObjectCommand({ Bucket: this.bucketName(bucket), Key: key }),
        { expiresIn: SIGNED_GET_EXPIRES_SECONDS },
      );
    }

    // PRIVATE access level in the public bucket still follows PUBLIC URL behavior.
    return this.publicUrl(key);
  }

  async createUploadUrl(input: CreateUploadUrlInput): Promise<UploadUrlResult> {
    const url = await getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.bucketName(input.bucket),
        Key: input.key,
        ContentType: input.mimeType,
        ContentLength: input.sizeBytes,
      }),
      {
        expiresIn: input.expiresInSeconds,
        // Sign both headers so the client cannot change the type or size.
        signableHeaders: new Set(['content-type', 'content-length']),
      },
    );

    return {
      url,
      method: 'PUT',
      headers: {
        'Content-Type': input.mimeType,
        'Content-Length': String(input.sizeBytes),
      },
      expiresAt: new Date(Date.now() + input.expiresInSeconds * 1000),
    };
  }

  async purgeCdnUrls(urls: string[]) {
    if (urls.length === 0) {
      return;
    }
    if (!this.cdnZoneId || !this.cdnApiToken) {
      this.logger.warn(
        `CDN purge skipped for ${urls.length} URL(s): CLOUDFLARE_ZONE_ID / CLOUDFLARE_API_TOKEN not configured`,
      );
      return;
    }

    for (let i = 0; i < urls.length; i += CDN_PURGE_BATCH_SIZE) {
      const files = urls.slice(i, i + CDN_PURGE_BATCH_SIZE);
      const response = await fetch(
        `https://api.cloudflare.com/client/v4/zones/${this.cdnZoneId}/purge_cache`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.cdnApiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ files }),
        },
      );
      if (!response.ok) {
        this.logger.error(
          `CDN purge failed with HTTP ${response.status} for ${files.length} URL(s)`,
        );
        throw new InternalServerErrorException('CDN cache purge failed');
      }
    }
  }

  private bucketName(bucket: MediaBucket = MediaBucket.PUBLIC) {
    if (bucket === MediaBucket.PUBLIC) {
      return this.bucket;
    }
    if (!this.privateBucket) {
      throw new InternalServerErrorException(
        'Private storage bucket is not configured',
      );
    }
    return this.privateBucket;
  }

  private publicUrl(key: string) {
    return `${this.publicBaseUrl.replace(/\/$/, '')}/${this.encodeKey(key)}`;
  }

  private encodeKey(key: string) {
    return key
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');
  }

  private isNotFound(error: unknown) {
    return (
      error instanceof S3ServiceException &&
      (error.name === 'NotFound' || error.$metadata.httpStatusCode === 404)
    );
  }
}
