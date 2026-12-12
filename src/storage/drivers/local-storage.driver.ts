import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createWriteStream } from 'node:fs';
import {
  copyFile,
  mkdir,
  open,
  readFile,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  MediaAccessLevel,
  MediaBucket,
} from '../../../generated/prisma/client.js';
import {
  signLocalStorageToken,
  verifyLocalStorageToken,
} from '../local-upload-token.util';
import {
  AcceptSignedUploadInput,
  CopyObjectInput,
  CreateUploadUrlInput,
  ObjectHead,
  PutObjectInput,
  SignedDownload,
  StorageDriverClient,
  UploadUrlResult,
} from './storage-driver.interface';

const SIGNED_GET_EXPIRES_SECONDS = 60 * 15;

const MIME_BY_EXTENSION: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
};

/**
 * Dev storage on local disk. PUBLIC objects live under LOCAL_UPLOAD_ROOT
 * (served statically at /uploads); PRIVATE objects live under
 * LOCAL_PRIVATE_UPLOAD_ROOT, which is never served statically. Presigned
 * PUT/GET URLs are emulated with signed tokens handled by DevUploadsController.
 */
@Injectable()
export class LocalStorageDriver implements StorageDriverClient {
  private readonly uploadRoot: string;
  private readonly privateUploadRoot: string;
  private readonly publicBaseUrl: string;
  private readonly apiBaseUrl: string;
  private readonly tokenSecret: string;

  constructor(private readonly config: ConfigService) {
    this.uploadRoot = this.config.get<string>('LOCAL_UPLOAD_ROOT', 'uploads');
    this.privateUploadRoot = this.config.get<string>(
      'LOCAL_PRIVATE_UPLOAD_ROOT',
      'uploads-private',
    );
    this.publicBaseUrl = this.config.get<string>(
      'LOCAL_UPLOAD_PUBLIC_URL',
      'http://localhost:3000/uploads',
    );
    const port = this.config.get<number>('PORT', 3000);
    const apiPrefix = this.config.get<string>('API_PREFIX', 'api/v1');
    // Set to a LAN address when testing uploads from a phone.
    this.apiBaseUrl = this.config.get<string>(
      'LOCAL_API_PUBLIC_URL',
      `http://localhost:${port}/${apiPrefix}`,
    );
    this.tokenSecret = this.config.getOrThrow<string>('JWT_SECRET');
  }

  async putObject(input: PutObjectInput) {
    const path = this.getSafePath(input.key, input.bucket);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, input.buffer);
  }

  async getObject(key: string, bucket: MediaBucket = MediaBucket.PUBLIC) {
    return readFile(this.getSafePath(key, bucket));
  }

  async getObjectRange(
    key: string,
    bucket: MediaBucket,
    start: number,
    endInclusive: number,
  ) {
    const handle = await open(this.getSafePath(key, bucket), 'r');
    try {
      const length = Math.max(0, endInclusive - start + 1);
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, start);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  async headObject(
    key: string,
    bucket: MediaBucket,
  ): Promise<ObjectHead | null> {
    try {
      const info = await stat(this.getSafePath(key, bucket));
      return {
        sizeBytes: info.size,
        mimeType: MIME_BY_EXTENSION[extname(key).toLowerCase()] ?? null,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  async copyObject(input: CopyObjectInput) {
    const target = this.getSafePath(input.key, input.toBucket);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(this.getSafePath(input.key, input.fromBucket), target);
  }

  async deleteObject(key: string, bucket: MediaBucket = MediaBucket.PUBLIC) {
    await unlink(this.getSafePath(key, bucket)).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') {
          throw error;
        }
      },
    );
  }

  getUrl(
    key: string,
    accessLevel: MediaAccessLevel,
    bucket: MediaBucket = MediaBucket.PUBLIC,
  ) {
    void accessLevel;
    if (bucket === MediaBucket.PRIVATE) {
      const token = signLocalStorageToken(
        {
          op: 'get',
          key,
          bucket,
          exp: Date.now() + SIGNED_GET_EXPIRES_SECONDS * 1000,
        },
        this.tokenSecret,
      );
      return Promise.resolve(`${this.devUploadsUrl()}/${token}`);
    }

    const encodedKey = key
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');
    return Promise.resolve(
      `${this.publicBaseUrl.replace(/\/$/, '')}/${encodedKey}`,
    );
  }

  createUploadUrl(input: CreateUploadUrlInput): Promise<UploadUrlResult> {
    const expiresAt = new Date(Date.now() + input.expiresInSeconds * 1000);
    const token = signLocalStorageToken(
      {
        op: 'put',
        key: input.key,
        bucket: input.bucket,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        exp: expiresAt.getTime(),
      },
      this.tokenSecret,
    );

    return Promise.resolve({
      url: `${this.devUploadsUrl()}/${token}`,
      method: 'PUT',
      headers: {
        'Content-Type': input.mimeType,
        'Content-Length': String(input.sizeBytes),
      },
      expiresAt,
    });
  }

  purgeCdnUrls(urls: string[]) {
    void urls;
    return Promise.resolve();
  }

  async acceptSignedUpload(input: AcceptSignedUploadInput) {
    const payload = verifyLocalStorageToken(input.token, this.tokenSecret);
    if (!payload || payload.op !== 'put') {
      throw new ForbiddenException('Upload URL is invalid or expired');
    }
    if (input.contentType !== payload.mimeType) {
      throw new BadRequestException('Content-Type does not match upload URL');
    }
    if (input.contentLength !== payload.sizeBytes) {
      throw new BadRequestException('Content-Length does not match upload URL');
    }

    const path = this.getSafePath(payload.key, payload.bucket);
    await mkdir(dirname(path), { recursive: true });

    let received = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        received += chunk.length;
        if (received > payload.sizeBytes) {
          callback(new BadRequestException('Upload exceeds declared size'));
          return;
        }
        callback(null, chunk);
      },
    });

    try {
      await pipeline(input.body, limit, createWriteStream(path));
    } catch (error) {
      await this.deleteObject(payload.key, payload.bucket);
      throw error;
    }
    if (received !== payload.sizeBytes) {
      await this.deleteObject(payload.key, payload.bucket);
      throw new BadRequestException('Upload is shorter than declared size');
    }
  }

  async resolveSignedDownload(token: string): Promise<SignedDownload> {
    const payload = verifyLocalStorageToken(token, this.tokenSecret);
    if (!payload || payload.op !== 'get') {
      throw new ForbiddenException('Download URL is invalid or expired');
    }
    const head = await this.headObject(payload.key, payload.bucket);
    if (!head) {
      throw new NotFoundException('File not found');
    }
    return {
      filePath: this.getSafePath(payload.key, payload.bucket),
      mimeType: head.mimeType,
    };
  }

  private devUploadsUrl() {
    return `${this.apiBaseUrl.replace(/\/$/, '')}/dev/uploads`;
  }

  private getSafePath(key: string, bucket: MediaBucket = MediaBucket.PUBLIC) {
    const normalized = normalize(key).replace(/^(\.\.[/\\])+/, '');
    const root =
      bucket === MediaBucket.PRIVATE ? this.privateUploadRoot : this.uploadRoot;
    return join(process.cwd(), root, normalized);
  }
}
