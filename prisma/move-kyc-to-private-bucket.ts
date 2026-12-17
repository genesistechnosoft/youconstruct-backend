/**
 * Move KYC files (Aadhaar, PAN, GST) from the public R2 bucket to the private
 * one, including documents that were since replaced.
 *
 * Per file: copy to private, check the size, update media.bucket, then delete
 * the public copy and purge it from the Cloudflare cache. Safe to re-run.
 *
 * Requires DATABASE_URL, R2_* (with R2_PRIVATE_BUCKET); CLOUDFLARE_ZONE_ID and
 * CLOUDFLARE_API_TOKEN are needed for the cache purge.
 *
 * Usage:
 *   pnpm run media:move-kyc-private              # dry run, changes nothing
 *   pnpm run media:move-kyc-private -- --apply
 */
import 'dotenv/config';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import {
  MediaBucket,
  MediaProcessingStatus,
  PrismaClient,
  StorageDriver,
} from '../generated/prisma/client.js';

const KYC_KEY_PREFIX = 'kyc/';
const PURGE_BATCH_SIZE = 30;

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function encodeKey(key: string) {
  return key.split('/').map(encodeURIComponent).join('/');
}

async function main() {
  const apply = process.argv.includes('--apply');
  const publicBucket = requiredEnv('R2_BUCKET');
  const privateBucket = requiredEnv('R2_PRIVATE_BUCKET');
  if (publicBucket === privateBucket) {
    throw new Error('R2_BUCKET and R2_PRIVATE_BUCKET must be different');
  }
  const publicBaseUrl = requiredEnv('R2_PUBLIC_BASE_URL').replace(/\/$/, '');

  const s3 = new S3Client({
    region: process.env.R2_REGION ?? 'auto',
    endpoint:
      process.env.R2_ENDPOINT ??
      `https://${requiredEnv('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: requiredEnv('R2_ACCESS_KEY_ID'),
      secretAccessKey: requiredEnv('R2_SECRET_ACCESS_KEY'),
    },
  });
  const pool = new Pool({ connectionString: requiredEnv('DATABASE_URL') });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

  /** Object size, or null when it does not exist. */
  const sizeOf = async (bucket: string, key: string) => {
    try {
      const head = await s3.send(
        new HeadObjectCommand({ Bucket: bucket, Key: key }),
      );
      return head.ContentLength ?? 0;
    } catch (error) {
      if (
        error instanceof S3ServiceException &&
        error.$metadata.httpStatusCode === 404
      ) {
        return null;
      }
      throw error;
    }
  };

  const copyToPrivate = async (key: string) => {
    const publicSize = await sizeOf(publicBucket, key);
    const privateSize = await sizeOf(privateBucket, key);
    if (publicSize === null) {
      if (privateSize === null) {
        throw new Error('file is missing from both buckets');
      }
      return;
    }
    if (privateSize !== publicSize) {
      await s3.send(
        new CopyObjectCommand({
          Bucket: privateBucket,
          Key: key,
          CopySource: `${publicBucket}/${encodeKey(key)}`,
        }),
      );
      if ((await sizeOf(privateBucket, key)) !== publicSize) {
        throw new Error('the private copy has a different size');
      }
    }
  };

  const failures: string[] = [];
  const publicUrls: string[] = [];
  let moved = 0;

  try {
    // Rows already marked private are re-checked, in case an earlier run
    // stopped before deleting the public copy.
    const rows = await prisma.media.findMany({
      where: {
        originalKey: { startsWith: KYC_KEY_PREFIX },
        storageDriver: StorageDriver.R2,
      },
      select: {
        id: true,
        bucket: true,
        processingStatus: true,
        originalKey: true,
        optimizedKey: true,
        thumbnailKey: true,
      },
    });
    const toMove = rows.filter((row) => row.bucket === MediaBucket.PUBLIC);
    console.log(
      `move_kyc apply=${apply} records=${rows.length} public=${toMove.length}`,
    );

    for (const row of rows) {
      const keys = [row.originalKey, row.optimizedKey, row.thumbnailKey].filter(
        (key): key is string => Boolean(key),
      );
      const isPublic = row.bucket === MediaBucket.PUBLIC;
      try {
        if (!apply) {
          if (isPublic) {
            console.log(`dry_run mediaId=${row.id} files=${keys.length}`);
          }
          continue;
        }
        if (
          isPublic &&
          row.processingStatus === MediaProcessingStatus.PROCESSING
        ) {
          throw new Error('still being processed, run again later');
        }
        if (isPublic) {
          for (const key of keys) {
            await copyToPrivate(key);
          }
          await prisma.media.update({
            where: { id: row.id },
            data: { bucket: MediaBucket.PRIVATE },
            select: { id: true },
          });
          moved += 1;
        }
        for (const key of keys) {
          if ((await sizeOf(publicBucket, key)) === null) {
            continue;
          }
          if ((await sizeOf(privateBucket, key)) === null) {
            throw new Error('no private copy, public file kept');
          }
          await s3.send(
            new DeleteObjectCommand({ Bucket: publicBucket, Key: key }),
          );
          publicUrls.push(`${publicBaseUrl}/${encodeKey(key)}`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push(`mediaId=${row.id}: ${message}`);
      }
    }

    const linkOnly = await prisma.kycDocument.findMany({
      where: { mediaId: null, fileUrl: { not: null } },
      select: { id: true, documentType: true },
    });
    for (const document of linkOnly) {
      console.log(
        `manual kycDocumentId=${document.id} type=${document.documentType}: only a link is stored, no file record`,
      );
    }
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }

  await purgeCache(publicUrls);
  console.log(
    `done moved=${moved} publicFilesDeleted=${publicUrls.length} failed=${failures.length}`,
  );
  if (failures.length > 0) {
    failures.forEach((failure) => console.error(failure));
    throw new Error(`${failures.length} record(s) were not fully moved`);
  }
}

async function purgeCache(urls: string[]) {
  if (urls.length === 0) {
    return;
  }
  const zoneId = process.env.CLOUDFLARE_ZONE_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!zoneId || !token) {
    console.warn(
      `Cache not purged (Cloudflare keys are not set). Purge ${urls.length} file(s) under ${KYC_KEY_PREFIX} in the Cloudflare dashboard.`,
    );
    return;
  }
  for (let i = 0; i < urls.length; i += PURGE_BATCH_SIZE) {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ files: urls.slice(i, i + PURGE_BATCH_SIZE) }),
      },
    );
    if (!response.ok) {
      console.error(
        `Cache purge failed (HTTP ${response.status}). Purge files under ${KYC_KEY_PREFIX} in the Cloudflare dashboard.`,
      );
      return;
    }
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
