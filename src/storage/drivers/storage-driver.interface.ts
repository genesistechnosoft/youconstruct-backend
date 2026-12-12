import type { Readable } from 'node:stream';
import {
  MediaAccessLevel,
  MediaBucket,
} from '../../../generated/prisma/client.js';

export interface PutObjectInput {
  key: string;
  buffer: Buffer;
  mimeType: string;
  /** Defaults to PUBLIC. */
  bucket?: MediaBucket;
  cacheControl?: string;
}

export interface CreateUploadUrlInput {
  key: string;
  mimeType: string;
  /** Exact size the client must upload; signed into the URL. */
  sizeBytes: number;
  bucket: MediaBucket;
  expiresInSeconds: number;
}

export interface UploadUrlResult {
  url: string;
  method: 'PUT';
  /** Headers the client must send unchanged with the PUT. */
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface ObjectHead {
  sizeBytes: number;
  mimeType: string | null;
}

export interface CopyObjectInput {
  key: string;
  fromBucket: MediaBucket;
  toBucket: MediaBucket;
  /** When set, replaces the object's Cache-Control on the copy. */
  cacheControl?: string;
}

export interface AcceptSignedUploadInput {
  token: string;
  contentType: string | undefined;
  contentLength: number;
  body: Readable;
}

export interface SignedDownload {
  filePath: string;
  mimeType: string | null;
}

export interface StorageDriverClient {
  putObject(input: PutObjectInput): Promise<void>;
  getObject(key: string, bucket?: MediaBucket): Promise<Buffer>;
  /** Reads bytes [start, endInclusive]. Returns fewer bytes when the object is shorter. */
  getObjectRange(
    key: string,
    bucket: MediaBucket,
    start: number,
    endInclusive: number,
  ): Promise<Buffer>;
  /** Null when the object does not exist. */
  headObject(key: string, bucket: MediaBucket): Promise<ObjectHead | null>;
  copyObject(input: CopyObjectInput): Promise<void>;
  /** Missing objects are ignored. */
  deleteObject(key: string, bucket?: MediaBucket): Promise<void>;
  /** PRIVATE-bucket objects always get a short-lived signed URL. */
  getUrl(
    key: string,
    accessLevel: MediaAccessLevel,
    bucket?: MediaBucket,
  ): Promise<string>;
  createUploadUrl(input: CreateUploadUrlInput): Promise<UploadUrlResult>;
  /** Purges public URLs from the CDN cache. No-op where there is no CDN. */
  purgeCdnUrls(urls: string[]): Promise<void>;
  /** Local driver only: receives a PUT to a URL from createUploadUrl. */
  acceptSignedUpload?(input: AcceptSignedUploadInput): Promise<void>;
  /** Local driver only: resolves a signed GET URL from getUrl. */
  resolveSignedDownload?(token: string): Promise<SignedDownload>;
}
