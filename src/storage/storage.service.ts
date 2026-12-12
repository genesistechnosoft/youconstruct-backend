import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  MediaAccessLevel,
  MediaBucket,
  StorageDriver,
} from '../../generated/prisma/client.js';
import { STORAGE_DRIVER_CLIENT } from './storage.constants';
import type {
  AcceptSignedUploadInput,
  CopyObjectInput,
  CreateUploadUrlInput,
  StorageDriverClient,
} from './drivers/storage-driver.interface';

@Injectable()
export class StorageService {
  readonly driver: StorageDriver;

  constructor(
    private readonly config: ConfigService,
    @Inject(STORAGE_DRIVER_CLIENT)
    private readonly client: StorageDriverClient,
  ) {
    this.driver =
      this.config.get<string>('STORAGE_DRIVER', 'LOCAL').toUpperCase() === 'R2'
        ? StorageDriver.R2
        : StorageDriver.LOCAL;
  }

  putObject(
    key: string,
    buffer: Buffer,
    mimeType: string,
    options: { bucket?: MediaBucket; cacheControl?: string } = {},
  ) {
    return this.client.putObject({ key, buffer, mimeType, ...options });
  }

  getObject(key: string, bucket?: MediaBucket) {
    return this.client.getObject(key, bucket);
  }

  getObjectRange(
    key: string,
    bucket: MediaBucket,
    start: number,
    endInclusive: number,
  ) {
    return this.client.getObjectRange(key, bucket, start, endInclusive);
  }

  headObject(key: string, bucket: MediaBucket) {
    return this.client.headObject(key, bucket);
  }

  copyObject(input: CopyObjectInput) {
    return this.client.copyObject(input);
  }

  /** Copies to the target bucket, then deletes the source. Safe to retry. */
  async moveObject(input: CopyObjectInput) {
    if (input.fromBucket === input.toBucket) {
      return;
    }
    const source = await this.client.headObject(input.key, input.fromBucket);
    if (source) {
      await this.client.copyObject(input);
      await this.client.deleteObject(input.key, input.fromBucket);
      return;
    }
    // Source already gone: a previous attempt may have finished the copy.
    const target = await this.client.headObject(input.key, input.toBucket);
    if (!target) {
      throw new NotFoundException('Stored file not found');
    }
  }

  deleteObject(key: string, bucket?: MediaBucket) {
    return this.client.deleteObject(key, bucket);
  }

  getUrl(key: string, accessLevel: MediaAccessLevel, bucket?: MediaBucket) {
    return this.client.getUrl(key, accessLevel, bucket);
  }

  createUploadUrl(input: CreateUploadUrlInput) {
    return this.client.createUploadUrl(input);
  }

  purgeCdnUrls(urls: string[]) {
    return this.client.purgeCdnUrls(urls);
  }

  /** Dev-only: true when signed uploads/downloads are served by this API. */
  get isLocalSigningEnabled() {
    return (
      this.driver === StorageDriver.LOCAL &&
      typeof this.client.acceptSignedUpload === 'function' &&
      typeof this.client.resolveSignedDownload === 'function'
    );
  }

  acceptSignedUpload(input: AcceptSignedUploadInput) {
    if (!this.client.acceptSignedUpload) {
      throw new NotFoundException();
    }
    return this.client.acceptSignedUpload(input);
  }

  resolveSignedDownload(token: string) {
    if (!this.client.resolveSignedDownload) {
      throw new NotFoundException();
    }
    return this.client.resolveSignedDownload(token);
  }
}
