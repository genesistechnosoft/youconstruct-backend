export const REEL_SETTINGS_NAMESPACE = 'reels';

export const REEL_SETTING_KEYS = {
  AUTO_APPROVE_ENABLED: 'autoApproveEnabled',
  RETENTION_DAYS: 'retentionDays',
  MIN_DURATION_SECONDS: 'minDurationSeconds',
  MAX_DURATION_SECONDS: 'maxDurationSeconds',
  MAX_UPLOAD_MB: 'maxUploadMb',
  DAILY_UPLOAD_LIMIT: 'dailyUploadLimit',
  MAX_PENDING_PER_AUTHOR: 'maxPendingPerAuthor',
} as const;

export const REEL_VIDEO_MIME_TYPES = ['video/mp4'] as const;
export const REEL_POSTER_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const REEL_POSTER_EXTENSIONS: Record<
  (typeof REEL_POSTER_MIME_TYPES)[number],
  string
> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export const REEL_POSTER_MAX_BYTES = 1024 * 1024;
export const REEL_POSTER_MIN_SIDE = 100;
export const REEL_POSTER_MAX_SIDE = 4096;

/** H.264 only for v1: plays everywhere without server transcoding. */
export const REEL_ALLOWED_VIDEO_CODECS = ['avc1', 'avc3'];
export const REEL_ALLOWED_AUDIO_CODECS = ['mp4a'];
export const REEL_MAX_VIDEO_SIDE = 1920;
/** Average bitrate cap (bits per second); the app targets ~2 Mbps. */
export const REEL_MAX_AVERAGE_BITRATE = 5_000_000;

export const REEL_UPLOAD_URL_EXPIRES_SECONDS = 30 * 60;
export const REEL_PUBLIC_CACHE_CONTROL = 'public, max-age=86400';

export const REEL_MAX_PRODUCT_TAGS = 5;
export const REEL_CAPTION_MAX_LENGTH = 500;

export const REEL_SHORT_CODE_LENGTH = 8;
export const REEL_SHORT_CODE_ALPHABET =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
