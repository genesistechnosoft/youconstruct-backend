import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  MediaAccessLevel,
  MediaBucket,
} from '../../../generated/prisma/client.js';
import { StorageService } from '../../storage/storage.service';
import {
  REEL_POSTER_EXTENSIONS,
  REEL_POSTER_MIME_TYPES,
  REEL_PUBLIC_CACHE_CONTROL,
  REEL_UPLOAD_URL_EXPIRES_SECONDS,
} from './reels.constants';

export type ReelFileRef = { key: string; bucket: MediaBucket };

/** Storage operations for reel video + poster files. No database access. */
@Injectable()
export class ReelFilesService {
  constructor(private readonly storageService: StorageService) {}

  buildKeys(
    reelId: string,
    posterMimeType: (typeof REEL_POSTER_MIME_TYPES)[number],
  ) {
    return {
      videoKey: `reels/${reelId}/${randomUUID()}.mp4`,
      posterKey: `reels/${reelId}/${randomUUID()}${REEL_POSTER_EXTENSIONS[posterMimeType]}`,
    };
  }

  createUploadUrl(key: string, mimeType: string, sizeBytes: number) {
    return this.storageService.createUploadUrl({
      key,
      mimeType,
      sizeBytes,
      bucket: MediaBucket.PRIVATE,
      expiresInSeconds: REEL_UPLOAD_URL_EXPIRES_SECONDS,
    });
  }

  headObject(file: ReelFileRef) {
    return this.storageService.headObject(file.key, file.bucket);
  }

  /** CDN URL for public files, 15-minute signed URL for private ones. */
  urlFor(file: ReelFileRef) {
    return this.storageService.getUrl(
      file.key,
      MediaAccessLevel.PUBLIC,
      file.bucket,
    );
  }

  async moveToPublic(keys: string[]) {
    for (const key of keys) {
      await this.storageService.moveObject({
        key,
        fromBucket: MediaBucket.PRIVATE,
        toBucket: MediaBucket.PUBLIC,
        cacheControl: REEL_PUBLIC_CACHE_CONTROL,
      });
    }
  }

  /** Moves files back to the private bucket, then drops them from the CDN cache. */
  async moveToPrivate(keys: string[]) {
    const publicUrls: string[] = [];
    for (const key of keys) {
      publicUrls.push(
        await this.storageService.getUrl(
          key,
          MediaAccessLevel.PUBLIC,
          MediaBucket.PUBLIC,
        ),
      );
      await this.storageService.moveObject({
        key,
        fromBucket: MediaBucket.PUBLIC,
        toBucket: MediaBucket.PRIVATE,
      });
    }
    await this.storageService.purgeCdnUrls(publicUrls);
  }

  /** Deletes from both buckets; missing files are ignored. */
  async deleteEverywhere(keys: string[]) {
    for (const key of keys) {
      await this.storageService.deleteObject(key, MediaBucket.PRIVATE);
      await this.storageService.deleteObject(key, MediaBucket.PUBLIC);
    }
  }
}
