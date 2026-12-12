# Reels: architecture plan (v1)

Short vertical videos posted by vendors and professionals, moderated by admins, shown in a public feed.

## 1. Decisions

| Area | Decision |
| --- | --- |
| Authors | Vendors and professionals (owners + team members with `reels:manage`). Profile must be approved. |
| Upload channel | **Mobile app only** for new reels. Caption/product edits, delete and status views also work on the web dashboard. |
| Video processing | **No server transcoding.** The app compresses on device (720p H.264 MP4, faststart) and uploads straight to R2 with a presigned URL. The API only reads the file header to validate it. |
| Playback | Single-quality MP4 served from a public R2 bucket behind the Cloudflare CDN (custom domain, never `r2.dev`). |
| Length | 3s min, 60s max (platform setting). Any aspect ratio, 9:16 recommended. |
| Caption | Plain text, max 500 chars, no hashtags. |
| Linking | Vendor reels: tag up to 5 of their own active products. Professional reels: link one of their own published projects. Both optional. |
| Rate limits | 10 new reels per author per day, max 20 in `PENDING_REVIEW` per author. |
| Moderation | Every reel needs approval unless `reels.autoApproveEnabled` is on. **Once approved, caption/link edits go live without re-review.** Rejected reels cannot be resubmitted (upload a new one). |
| Admin removal | Admins can remove any reel with a reason. |
| Author suspended / deactivated | Their reels drop out of every feed (query filter). Nothing is deleted. |
| Retention | Rejected, admin-removed and owner-deleted reels keep video + poster for `reels.retentionDays` (default 90), then files are purged. DB rows and moderation history are kept forever. Failed/abandoned uploads purge after 24h. |
| Legal hold | Admin flag that stops the purge for a reel until it is turned off. |
| Views | Every open of a reel = `viewCount + 1`. No dedupe, no watch-time rule. Author views count too. Count is public. |
| Likes | Any logged-in user (customer, vendor, professional) can like / unlike a published reel. `likeCount` is public. Each user has a "liked reels" list. No notification per like. |
| Saves | "Watch later". Any logged-in user can save / unsave. Private: `saveCount` is shown only to the author. Each user has a "saved reels" list (newest saved first). Separate from the product wishlist. |
| Shares | Every reel gets a `shortCode` for links like `/r/Ab3dE9xK`. Tapping share calls an endpoint that adds 1 to `shareCount` (no checks, like views); the count is public. Link previews (Open Graph), universal / app links and the native share sheet are web and mobile work. Not-published reels return 404, so old links show "no longer available". No downloads or watermarks. |
| Liked / saved reels that get removed | Disappear from the lists; rows stay in the DB. Only published reels can be liked, saved or shared. |
| Viewing | Public, no login. |
| Feed | Newest first (`publishedAt desc`). Shown in global feed, professional profile, vendor store page, home page section. |
| Notifications | Author is notified on approve, reject (with reason) and remove (with reason). |
| Not in v1 | Comments, customer reports, ranking, hashtags, web uploads, adaptive streaming (HLS), admin restore of removed reels, like notifications, downloads. |

## 2. Why no server transcoding

Transcoding on the API box would slow the API down, and today BullMQ processors run inside the API process, so a queue alone does not move the work elsewhere. Managed transcoding (Cloudflare Stream) bills from day 1 (about $65/month at launch scale). Device compression + R2 costs ~$0 (R2 free tier: 10 GB storage, free egress; a 45s reel at 720p is ~11 MB, so ~900 reels free, then ~$1.50 per 100 GB/month).

The trade-off is one quality level (may buffer on slow 3G) and trusting the client to compress, which the header check bounds. All video handling sits behind a `ReelVideoProvider`-style seam in the service so we can later switch to Cloudflare Stream or a separate ffmpeg worker (HLS ladder) and re-encode old reels in the background without changing the reels API.

## 3. Storage: two buckets

R2 has no per-object permissions, and `R2StorageDriver.getUrl` currently returns a public URL for `PRIVATE` too. A pending or removed reel in the public bucket would be watchable by anyone holding the link. So:

- **Private bucket** (`R2_PRIVATE_BUCKET`, new): every upload lands here. Admins watch pending/removed reels through 15-minute signed GET URLs.
- **Public bucket** (existing `R2_BUCKET`, CDN domain `R2_PUBLIC_BASE_URL`): a reel's video + poster are copied here on publish.
- On remove/delete: copy back to private, delete from public, then **purge the CDN URLs** via the Cloudflare API (`CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN` with cache-purge permission).
- Keys are random (`reels/{reelId}/{uuid}.mp4`, `.../{uuid}.jpg`) and stay the same across buckets. Public objects get `Cache-Control: public, max-age=86400`.
- Move order: copy → DB status update → delete source. Each step is idempotent so a retry is safe.

`Media` gets a new `bucket` column (`MediaBucket { PUBLIC, PRIVATE }`, default `PUBLIC`) so `StorageService` knows where an object lives. Existing media is unaffected.

### `StorageDriverClient` additions

- `createUploadUrl({ key, mimeType, sizeBytes, bucket, expiresInSeconds })`: presigned PUT with `ContentType` and `ContentLength` signed, so the client must upload exactly the declared size.
- `headObject(key, bucket)`: size + content type.
- `getObjectRange(key, bucket, start, end)`: for the header check.
- `copyObject(key, fromBucket, toBucket)` and `deleteObject(key, bucket)`.
- `getUrl` aware of bucket (public URL vs signed URL).
- `purgeCdnUrls(urls)` (R2 driver only; no-op locally).

Local driver: two folders under `uploads/` plus a dev-only `PUT /api/v1/dev/uploads/:token` route (registered only when `STORAGE_DRIVER=local`) so the same presigned flow works without R2.

No R2 CORS rule is needed because browsers never upload.

## 4. Data model

```prisma
enum ReelAuthorType {
  VENDOR
  PROFESSIONAL
}

enum ReelStatus {
  UPLOADING          // row created, upload URLs issued
  PENDING_REVIEW
  PUBLISHED
  REJECTED
  REMOVED_BY_ADMIN
  DELETED_BY_OWNER
  FAILED             // validation failed or upload never completed
}

enum ReelModerationAction {
  SUBMITTED
  AUTO_APPROVED
  APPROVED
  REJECTED
  REMOVED
  DELETED_BY_OWNER
  CAPTION_EDITED
  LEGAL_HOLD_ON
  LEGAL_HOLD_OFF
  PURGED
  FAILED
}

model Reel {
  id                    String         @id @default(uuid())
  authorType            ReelAuthorType
  vendorProfileId       String?        // exactly one of these two is set (CHECK constraint in SQL)
  professionalProfileId String?
  createdByUserId       String
  caption               String?        @db.VarChar(500)
  projectId             String?        // professional reels only
  status                ReelStatus     @default(UPLOADING)
  failureReason         String?
  rejectionReason       String?
  removalReason         String?
  reviewedByUserId      String?
  reviewedAt            DateTime?
  removedByUserId       String?
  removedAt             DateTime?
  publishedAt           DateTime?
  durationSeconds       Float?
  width                 Int?
  height                Int?
  shortCode             String         @unique @db.VarChar(12) // share link code
  viewCount             Int            @default(0)
  likeCount             Int            @default(0)
  saveCount             Int            @default(0)  // author-only
  shareCount            Int            @default(0)
  isOnLegalHold         Boolean        @default(false)
  legalHoldReason       String?
  legalHoldByUserId     String?
  legalHoldAt           DateTime?
  purgeAfter            DateTime?
  purgedAt              DateTime?
  uploadExpiresAt       DateTime?
  createdAt             DateTime       @default(now())
  updatedAt             DateTime       @updatedAt
  deletedAt             DateTime?      // set on owner delete

  @@index([status, publishedAt])
  @@index([vendorProfileId, status])
  @@index([professionalProfileId, status])
  @@index([purgeAfter, purgedAt, isOnLegalHold])
  @@index([status, uploadExpiresAt])
  @@map("reels")
}

model ReelProductTag {
  id        String   @id @default(uuid())
  reelId    String
  productId String
  sortOrder Int      @default(0)
  createdAt DateTime @default(now())

  @@unique([reelId, productId])
  @@index([productId])
  @@map("reel_product_tags")
}

enum ReelEngagementType {
  LIKE
  SAVE
}

model ReelEngagement {             // likes + saves, one row per user / reel / type
  id          String             @id @default(uuid())
  reelId      String
  userId      String
  type        ReelEngagementType
  activatedAt DateTime           @default(now()) // last turned on; orders the lists
  createdAt   DateTime           @default(now())
  updatedAt   DateTime           @updatedAt
  deletedAt   DateTime?          // set on unlike / unsave

  @@unique([reelId, userId, type])
  @@index([userId, type, deletedAt, activatedAt])
  @@map("reel_engagements")
}

model ReelModerationEvent {        // append-only evidence trail
  id          String               @id @default(uuid())
  reelId      String
  action      ReelModerationAction
  fromStatus  ReelStatus?
  toStatus    ReelStatus?
  actorUserId String?              // null for system jobs
  reason      String?
  metadata    Json?
  createdAt   DateTime             @default(now())

  @@index([reelId, createdAt])
  @@map("reel_moderation_events")
}
```

Media:

- Video and poster are `Media` rows (`ownerType` VENDOR/PROFESSIONAL, `fileType` VIDEO/IMAGE, `bucket`), attached via `media_links` with `entityType = REEL`, context `REEL` (video) and `THUMBNAIL` (poster). No URLs on `reels`.
- Enum additions: `MediaEntityType.REEL`, `MediaBucket`, new `Media.bucket` column. `MediaContext.REEL` already exists.

Migrations: `20261211130000_reels_foundation` (enums, tables, `Media.bucket`, CHECK that exactly one author FK is set and matches `authorType`) and `20261211140000_reel_engagements` (engagement table, counters, `shortCode`, non-negative counter CHECK).

Engagement rules:

- Like / save: upsert on `(reelId, userId, type)`. Turning on clears `deletedAt` and sets `activatedAt = now()`; turning off sets `deletedAt`. The matching counter on `reels` changes in the same `$transaction`, only when the state actually flips, so double taps and retries cannot skew it. Both directions are idempotent.
- `shortCode`: 8 random base62 characters generated at create; retry on a unique conflict.

## 5. Status flow

```
create ─► UPLOADING ─(complete + header OK)─► PENDING_REVIEW ─approve─► PUBLISHED
              │                     └─ autoApprove ON ─────────────────►  │
              ├─ header check fails ─► FAILED (files deleted now)         │
              └─ not completed in 24h ─► FAILED (files deleted)           │
PENDING_REVIEW ─reject─► REJECTED                                         │
PENDING_REVIEW / PUBLISHED ─owner delete─► DELETED_BY_OWNER               │
PUBLISHED ─admin remove─► REMOVED_BY_ADMIN ◄──────────────────────────────┘

REJECTED / REMOVED_BY_ADMIN / DELETED_BY_OWNER:
  purgeAfter = now + retentionDays
  daily job: purgeAfter < now AND NOT isOnLegalHold AND purgedAt IS NULL
    → delete files from R2, soft-delete Media + media_links, set purgedAt, log PURGED
  (status is unchanged; row + history stay forever)
```

Every transition writes a `reel_moderation_events` row in the same `$transaction` as the status change.

## 6. Upload flow (mobile)

1. **App compresses**: longest side ≤ 1280, H.264, ~2 Mbps, AAC 128 kbps (or no audio), MP4 with `moov` at the start (faststart). Generates a JPEG poster (`expo-video-thumbnails`). Suggested library: `react-native-compressor`.
2. **`POST /vendor/reels`** (or `/professional/reels`) with `{ caption?, productIds? | projectId?, video: { mimeType: "video/mp4", sizeBytes }, poster: { mimeType: "image/jpeg", sizeBytes } }`.
   - Checks: approved profile, daily limit, pending cap, `sizeBytes ≤ reels.maxUploadMb`, poster ≤ 1 MB, products/project belong to the author and are active/published.
   - Creates `Reel(UPLOADING)`, two `Media(PENDING, bucket PRIVATE)` rows + links, `uploadExpiresAt = now + 30 min`.
   - Returns `{ reel, videoUpload: { url, headers }, posterUpload: { url, headers }, expiresAt }`.
3. **App PUTs both files** directly to R2 with the exact `Content-Type` and `Content-Length`.
4. **`POST /vendor/reels/:id/complete`**:
   - `headObject` both files (exist, sizes match).
   - Range-read the first ~1 MB of the video and parse it with the built-in MP4 box parser (`reel-video-header.parser.ts`, no dependency and no ffmpeg/ffprobe binary on the server; usually 3 small range reads). Require: MP4 container, `moov` near the start, H.264 video, AAC or no audio, duration within `min..maxDurationSeconds`, longest side ≤ 1920, average bitrate ≤ ~4 Mbps.
   - Poster: `sharp` metadata check (JPEG/PNG/WebP, sane dimensions).
   - Store duration/width/height, mark Media `READY`.
   - `autoApproveEnabled` → publish now (move files to public bucket, `PUBLISHED`, `AUTO_APPROVED` event). Otherwise `PENDING_REVIEW`.
   - On failure: `FAILED` with a domain error code (`REEL_VIDEO_TOO_LONG`, `REEL_VIDEO_CODEC_UNSUPPORTED`, `REEL_VIDEO_NOT_FASTSTART`, `REEL_UPLOAD_MISSING`, ...), files deleted, error returned to the app.

"Mobile only" is enforced by the app UI. The backend cannot reliably tell web from mobile, so it does not try.

## 7. Endpoints

All under `/api/v1`. Vendor and professional controllers are parallel (same service).

### Vendor / Professional (`reels:view`, `reels:manage`)

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/vendor/reels` | Create reel, get upload URLs (mobile) |
| POST | `/vendor/reels/:id/complete` | Validate uploads, submit |
| GET | `/vendor/reels?status=&page=&limit=` | My reels with status, reasons and counts (page-based, like other owner lists) |
| GET | `/vendor/reels/:id` | One reel (signed URLs while not public) |
| PATCH | `/vendor/reels/:id` | Edit caption / product tags (or `projectId`). Allowed in `PENDING_REVIEW` and `PUBLISHED`; published edits go live immediately. |
| DELETE | `/vendor/reels/:id` | Owner delete → `DELETED_BY_OWNER`, retention starts |

Same set under `/professional/reels`.

### Admin (`reels:moderate`)

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/admin/reels?status=&authorType=&search=&cursor=` | Moderation queue / search |
| GET | `/admin/reels/:id` | Detail with signed URLs (works during retention) + moderation history |
| PATCH | `/admin/reels/:id/approve` | `PENDING_REVIEW` → `PUBLISHED` |
| PATCH | `/admin/reels/:id/reject` | `{ reason }` → `REJECTED` |
| PATCH | `/admin/reels/:id/remove` | `{ reason }` → `REMOVED_BY_ADMIN` |
| PATCH | `/admin/reels/:id/legal-hold` | `{ isOnLegalHold, reason }` |

### Public (no auth)

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/reels?authorType=&vendorId=&professionalId=&cursor=&limit=` | Feed, newest first. Tabs: omit `authorType` for All, `VENDOR` for store reels, `PROFESSIONAL` for professional reels. `vendorId` / `professionalId` give a store or profile page its reels. Cursor paging: `meta { limit, hasMore, nextCursor }` |
| GET | `/reels/:id` | One published reel |
| GET | `/reels/by-code/:code` | Resolve a share link (`/r/:code`) to a published reel |
| POST | `/reels/:id/views` | `UPDATE reels SET "viewCount" = "viewCount" + 1 WHERE id = ? AND status = 'PUBLISHED'`. Throttled per IP. |
| POST | `/reels/:id/share` | `shareCount + 1` when the user taps share. No auth, throttled per IP. |
| GET | `/home` | Adds a `reels` section (latest ~10) |

### Any logged-in user (customer, vendor, professional)

| Method | Route | Purpose |
| --- | --- | --- |
| POST / DELETE | `/reels/:id/like` | Like / unlike (idempotent, throttled) |
| POST / DELETE | `/reels/:id/save` | Save / unsave (idempotent, throttled) |
| GET | `/reels/liked?cursor=` | My liked reels, newest liked first |
| GET | `/reels/saved?cursor=` | My saved reels, newest saved first |

These need login but no `@Permissions`, since the routes are outside `/vendor/`, `/admin/` and `/professional/`.

**`@OptionalAuth()`** (new decorator): today `JwtAuthGuard` skips token parsing on `@Public` routes. Public reel routes get `@OptionalAuth()`, which keeps them public but attaches the user when a valid Bearer token is sent, so responses can include `isLikedByMe` / `isSavedByMe`. An invalid or expired token is treated as logged out, not a 401.

Public reel shape: `id, shortCode, caption, videoUrl, posterUrl, mimeType, durationSeconds, width, height, viewCount, likeCount, shareCount, isLikedByMe, isSavedByMe, publishedAt, author { type, id, name, slug, avatarUrl }, products [{ id, name, slug, displayPrice, imageUrl }], project { id, title } | null`. `isLikedByMe` / `isSavedByMe` are `false` for logged-out callers. Author endpoints also return `saveCount`. Feed queries only return `PUBLISHED` reels whose author profile is approved and active, and only active products / published projects in the links.

## 8. Platform settings (`reels.*`)

| Key | Type | Default | Public | Notes |
| --- | --- | --- | --- | --- |
| `reels.autoApproveEnabled` | boolean | `false` | no | Checked at `complete`. |
| `reels.retentionDays` | number (1–3650) | `90` | no | Applied when a reel enters REJECTED / REMOVED / DELETED. |
| `reels.minDurationSeconds` | number | `3` | yes | App reads it to validate before upload. |
| `reels.maxDurationSeconds` | number | `60` | yes | |
| `reels.maxUploadMb` | number | `50` | yes | 60s at 2 Mbps ≈ 15 MB, so plenty of headroom. |
| `reels.dailyUploadLimit` | number | `10` | no | Per author profile. |
| `reels.maxPendingPerAuthor` | number | `20` | no | |

Changing `retentionDays` does not rewrite `purgeAfter` on reels already in retention.

## 9. Permissions

Add to `permissions.constants.ts` (constants + definitions), synced by `sync:permissions`:

- `VENDOR.REELS_VIEW = 'reels:view'`, `VENDOR.REELS_MANAGE = 'reels:manage'`
- `PROFESSIONAL.REELS_VIEW`, `PROFESSIONAL.REELS_MANAGE` (same keys, professional scope)
- `ADMIN.REELS_MODERATE = 'reels:moderate'` (covers approve/reject/remove/legal hold)

Write routes also require an approved profile (`requireApprovedProfile` / `getApprovedProfessionalOwner` equivalents).

## 10. Background jobs

One BullMQ queue `REELS_MAINTENANCE_QUEUE` with job schedulers (`upsertJobScheduler`). They only touch the DB and R2, so running inside the API process is fine.

Built in `reels-maintenance.service.ts` + `src/queue/processors/reels-maintenance.processor.ts`. Schedules are registered at boot with `upsertJobScheduler` (same ids on every instance, so no duplicates), timezone Asia/Kolkata. Each run handles at most 10 batches of 100 and leaves the rest for the next run.

- **`purge-expired-reels` (daily 03:00)**: REJECTED / REMOVED_BY_ADMIN / DELETED_BY_OWNER reels past `purgeAfter`, not on legal hold, not purged. The row is claimed first (`purgedAt` set with a conditional update that re-checks the legal hold), then files are deleted from both buckets, then Media + links are soft-deleted and a system `PURGED` event is written. If deleting files fails the claim is released so the next run retries. Rows and history are never deleted.
- **`cleanup-abandoned-uploads` (hourly :15)**: `UPLOADING` reels whose upload URLs expired more than 24h ago → files deleted, `FAILED` with failureReason "Upload was not completed in time" (system `FAILED` event, code `UPLOAD_ABANDONED`).
- **`repair-leaked-public-files` (hourly :45)**: non-published reels changed in the last 7 days that still have media in the PUBLIC bucket (a take-down that failed half way) → files moved back to private, CDN purged, `media.bucket` fixed.

Releasing a legal hold after `purgeAfter` has passed means the next daily run purges the files.

## 11. Module layout

```
src/modules/reels/
  reels.module.ts
  controllers/                     vendor-reels, professional-reels, admin-reels, public-reels (built)
  reels-author.service.ts          author flows: create, complete, list/get, edit, delete (built)
  reel-lifecycle.service.ts        publish / take-down with bucket moves, retention date (built; reused by moderation)
  reel-files.service.ts            storage keys, upload URLs, bucket moves, CDN purge (built)
  reel-upload-validator.service.ts duration / codec / resolution / bitrate / poster rules (built)
  reel-video-header.parser.ts      MP4 box parser over range reads (built)
  reels.repository.ts              all Prisma access (built)
  reels.constants.ts
  reels-moderation.service.ts      admin queue, detail + history, approve/reject/remove/legal hold, notifications, audit (built)
  reel-views.service.ts            owner / admin views with file URLs and history (built)
  reels-feed.service.ts            feed, share codes, views, likes, saves, shares, liked / saved lists, home strip (built)
  dto/
src/queue/processors/reels-maintenance.processor.ts
```

Also touched: `schema.prisma` + migration, storage drivers, `platform-settings.constants.ts`, `permissions.constants.ts`, `home.service.ts`, notifications, `app.module.ts`.

New env/config: `R2_PRIVATE_BUCKET`, `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN`. No new dependencies.

## 12. Build order

1. Schema, migration, enums, settings, permissions, storage driver additions (both drivers).
2. Author upload flow: create, complete, validator, list/get/edit/delete.
3. Moderation: approve/reject/remove, bucket moves, CDN purge, notifications, moderation events.
4. Public: `@OptionalAuth`, feed, share-code lookup, profile/store lists, home section, views, likes, saves, shares, liked / saved lists.
5. Maintenance jobs and legal hold.
6. Bruno: `reels/{public,vendor,professional,admin}/*.bru` with full `docs {}` blocks, `COVERAGE.md` lines.

Infra before launch: create the private R2 bucket, the API token with cache-purge permission, and confirm the public bucket is on a custom CDN domain.

## 13. Upgrade path (later)

When buffering complaints appear or volume grows: add adaptive streaming via Cloudflare Stream (~$5 per 1,000 min stored + $1 per 1,000 min watched) or a separate ffmpeg worker on its own machine producing an HLS ladder into R2. Switch Stream → self-hosted once the Stream watch bill passes ~$300–500/month. Uploads stay the same; old reels are re-encoded in the background.
