import { createHmac, timingSafeEqual } from 'node:crypto';
import { MediaBucket } from '../../generated/prisma/client.js';

/**
 * Signed tokens that stand in for R2 presigned URLs when STORAGE_DRIVER=local.
 * Format: base64url(JSON payload) + "." + base64url(HMAC-SHA256).
 */
export type LocalStorageTokenPayload =
  | {
      op: 'put';
      key: string;
      bucket: MediaBucket;
      mimeType: string;
      sizeBytes: number;
      exp: number;
    }
  | {
      op: 'get';
      key: string;
      bucket: MediaBucket;
      exp: number;
    };

export function signLocalStorageToken(
  payload: LocalStorageTokenPayload,
  secret: string,
): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${hmac(body, secret)}`;
}

/** Returns null when the token is malformed, tampered with or expired. */
export function verifyLocalStorageToken(
  token: string,
  secret: string,
): LocalStorageTokenPayload | null {
  const [body, signature] = token.split('.');
  if (!body || !signature) {
    return null;
  }

  const expected = Buffer.from(hmac(body, secret));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as LocalStorageTokenPayload;
    if (typeof payload.exp !== 'number' || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function hmac(body: string, secret: string) {
  return createHmac('sha256', `local-storage:${secret}`)
    .update(body)
    .digest('base64url');
}
