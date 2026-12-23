# 22 — Video Articles

> First-class video hosting and playback inside TechBase. How a `.mp4` / `.mov` upload becomes a transcoded, captioned, watchable video article; how courses sequence them; how we track watch progress.

Status: **draft**. Author: IT NetOps Team. Companion mock: `Docs/mocks/techbase-video.png` (right-side playlist + chapter list is the north-star UX).

> **Pipeline update (2026-12-23):** the transcode pipeline described in §0 shipped originally on a BullMQ `video` queue + `TechBase-VideoWorker` service. It now runs as a Python Inngest function — see **spec 21** for the current architecture. The decommission of the BullMQ queue/worker landed on `chore/decommission-video-bullmq`. Everything else in this spec (upload path, article/course model, player UI, chapters, captions) is unchanged.

---

## 0. First slice

The browser opens `/create`, picks **Video** in the article-kind picker, and uploads a file. Next presigns an upload, the browser `PUT`s to `/api/upload/object` (same proxy path as docx/pdf ingestion, spec 05), Next creates a `VideoJob` in the new `video_jobs` BullMQ queue, and returns the job id. A Node worker pulls the job and calls FastAPI `POST /video/process` with `Accept: text/event-stream`. The Python pipeline runs:

1. probe (`ffprobe` → duration, dimensions, codecs)
2. transcode (`ffmpeg` → HLS adaptive 360p/720p/1080p + MP4 download rendition)
3. poster (`ffmpeg` at `~10%` mark → `poster.jpg`)
4. transcript (`faster-whisper` → `captions.vtt` + full-text `transcript.json`)
5. persist (write `Video` row, link to the draft `Article`, set `status = "ready"`)

Every stage emits SSE events to `jobs:{id}:events` (reused Redis stream). The video detail page opens `GET /api/jobs/{id}/stream` for live progress; on `done` it navigates to the final article slug.

Storage layout (SeaweedFS bucket, new prefix):

```
videos/{videoId}/
  original.{ext}         uploaded source, kept for 90 days then pruned
  hls/master.m3u8        master playlist
  hls/360p/…ts
  hls/720p/…ts
  hls/1080p/…ts          optional, only if source ≥ 1080p
  download.mp4           single-file MP4 for "Download MP4"
  poster.jpg             16:9 cover image
  captions.vtt           WebVTT caption track (en)
  transcript.json        [{ start, end, text }], used for search + "Transcript" tab
```

What ships in the first PR (branch `feat/videos`):

- Prisma: `ArticleKind` enum, `Video` 1:1 table, `Course` / `CourseItem` / `CourseProgress` / `VideoWatch` tables, migration.
- `/create` kind-picker dialog (Article | Video); Video path routes to a new `/create/video` page with file-upload UI.
- `POST /api/videos` (Next → FastAPI) + `POST /api/videos/{id}/cancel`.
- FastAPI `POST /video/process` orchestrator with the five stages.
- Node worker `worker:video` (new BullMQ queue `video`).
- Video article page: `app/(app)/p/[slug]/page.tsx` branches on `article.kind`; a new `VideoPlayer` component (HLS.js + native fallback) + `VideoSidebar` (course playlist + chapter list) + `VideoTabs` (Overview / Transcript / Attachments / Comments).

Courses (model + minimal admin UI + playlist sidebar) ship in the same branch; a richer Course admin page (reorder, bulk add) comes in a follow-up PR.

---

## 1. Goals

1. **An IT how-to video is a first-class article.** Same URL shape (`/p/{slug}`), same permissions (spec 12), same categories/tags, same notes + feedback + versioning surface. Video is a *kind*, not a separate silo.
2. **Playable on anything modern.** HLS adaptive on Chrome/Edge/Firefox via HLS.js; native HLS on Safari; a plain MP4 download for offline.
3. **Captioned by default.** Every uploaded video gets a Whisper-generated WebVTT track. Users can edit the VTT in-app before publish (spec addition).
4. **Watchable at scale on a small server.** Transcode happens once, output is static HLS served by SeaweedFS; playback never hits FastAPI.
5. **Structured as courses.** A course is an ordered list of video articles with per-user progress; the sidebar in the mock drives off that model.
6. **Observable.** Transcode stages emit OTel spans analogous to the ingestion pipeline; ffmpeg stderr is captured on the `VideoJob.log` for failure forensics.

### 1.1 Non-goals (v1)

- Live streaming / RTMP ingest.
- DRM / signed-URL token issuing (SeaweedFS is on localhost; per-page permissions are enforced by the article read path).
- Automatic chapter detection. v1 accepts manually entered chapters only (title + timestamp list on the Video edit form).
- Multi-language captions. v1 = English only; other languages are a v1.1 addition using the same `captions_{lang}.vtt` pattern.
- In-app VTT caption editor. v1 generates and serves the Whisper output as-is; v1.1 adds an editor.

---

## 2. End-to-end flow

```
Browser ──PUT──▶  SeaweedFS  (original.mp4)
                             │ object key
                             ▼
                POST /api/videos          (Next creates Article kind=video, VideoJob)
                             │
                             ▼
                   ┌───────────────────┐
                   │  BullMQ "video"   │
                   └────────┬──────────┘
                            │ Node worker → FastAPI /video/process (SSE)
                            ▼
┌─────────────────────────────────────────────────────────────┐
│ Stage 1: probe       (ffprobe)              → ProbeResult   │
│ Stage 2: transcode   (ffmpeg → HLS + MP4)   → RenditionSet  │
│ Stage 3: poster      (ffmpeg -ss @10%)      → poster.jpg    │
│ Stage 4: transcript  (faster-whisper)       → .vtt + .json  │
│ Stage 5: persist     (write Video row)      → ready         │
└─────────────────────────────────────────────────────────────┘
                            │  (events each stage)
                            ▼
                 Redis stream "jobs:{id}:events"
                            │
                            ▼
                     SSE → Browser UI → redirect to /p/{slug}
```

Playback is static: browser requests `/videos/{id}/hls/master.m3u8` directly from SeaweedFS; neither Next nor FastAPI are in the hot path.

---

## 3. Content model

Prisma additions (full migration in `frontend/prisma/migrations/{timestamp}_add_videos/`).

### 3.1 Enum: `ArticleKind`

```prisma
enum ArticleKind {
  article      // the default — sections, blocks, the existing editor
  video        // one Video row, section-less

  @@schema("public")
}
```

### 3.2 `Article` changes

```prisma
model Article {
  // … existing fields …
  kind     ArticleKind @default(article)
  video    Video?                       // 1:1, only when kind = video
}
```

Backfill: `UPDATE "Article" SET kind='article'` (default handles it; no data changes for existing rows).

### 3.3 `Video`

```prisma
model Video {
  id              String    @id @default(cuid())
  articleId       String    @unique
  article         Article   @relation(fields: [articleId], references: [id], onDelete: Cascade)

  // Source
  originalKey     String    // SeaweedFS object key for the uploaded original
  originalBytes   Int
  originalName    String
  mimeType        String

  // Renditions
  masterPlaylistKey String?  // videos/{id}/hls/master.m3u8
  downloadMp4Key    String?  // videos/{id}/download.mp4
  posterKey         String?  // videos/{id}/poster.jpg
  captionsKey       String?  // videos/{id}/captions.vtt (WebVTT, en)
  transcriptKey     String?  // videos/{id}/transcript.json

  // Probed metadata
  durationSeconds   Int?
  width             Int?
  height            Int?
  videoCodec        String?
  audioCodec        String?

  // Manually entered chapters: [{ t: seconds, title }]
  chapters          Json      @default("[]")

  // Watch stats (aggregates; per-row detail lives in VideoWatch)
  totalWatchSeconds Int       @default(0)
  avgWatchSeconds   Int       @default(0)
  likes             Int       @default(0)

  status            VideoStatus @default(uploading)
  processingJobId   String?   @unique

  createdAt         DateTime  @default(now())
  updatedAt         DateTime  @updatedAt

  watches VideoWatch[]
  likesRel VideoLike[]

  @@index([status])
  @@schema("public")
}

enum VideoStatus {
  uploading
  queued
  processing
  ready
  failed

  @@schema("public")
}
```

### 3.4 `VideoWatch` — per-user progress

```prisma
model VideoWatch {
  videoId         String
  userId          String
  positionSeconds Int       @default(0)
  completed       Boolean   @default(false)
  firstWatchedAt  DateTime  @default(now())
  lastWatchedAt   DateTime  @default(now())

  video Video @relation(fields: [videoId], references: [id], onDelete: Cascade)
  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([videoId, userId])
  @@index([userId, lastWatchedAt])
  @@schema("public")
}
```

Updated by a throttled client beacon (one write every 15s + on `pause` / `ended` / `visibilitychange=hidden`).

### 3.5 `VideoLike`

```prisma
model VideoLike {
  videoId   String
  userId    String
  createdAt DateTime @default(now())

  video Video @relation(fields: [videoId], references: [id], onDelete: Cascade)
  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([videoId, userId])
  @@schema("public")
}
```

### 3.6 Courses

```prisma
model Course {
  id          String   @id @default(cuid())
  slug        String   @unique
  title       String
  description String?
  coverKey    String?  // optional S3 key for a cover image
  items       CourseItem[]
  progress    CourseProgress[]
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@schema("public")
}

model CourseItem {
  id        String  @id @default(cuid())
  courseId  String
  course    Course  @relation(fields: [courseId], references: [id], onDelete: Cascade)
  articleId String                   // a video article or any article
  article   Article @relation(fields: [articleId], references: [id], onDelete: Cascade)
  position  Int

  @@unique([courseId, position])
  @@index([articleId])
  @@schema("public")
}

model CourseProgress {
  courseId      String
  userId        String
  completedIds  String[]              // CourseItem ids completed (watched ≥ 90%)
  lastItemId    String?               // last item they opened
  updatedAt     DateTime  @updatedAt

  course Course @relation(fields: [courseId], references: [id], onDelete: Cascade)
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([courseId, userId])
  @@schema("public")
}
```

A course can mix articles and videos; when the right-rail playlist renders on a video page, each item's icon indicates kind (`▶` for video, `📄` for article).

---

## 4. Create flow — article-kind picker

Clicking **New Article** opens a modal (shadcn `Dialog`) with two cards:

```
┌──────────────────────┐   ┌──────────────────────┐
│       📄  Article      │   │       ▶  Video       │
│  Steps, callouts,    │   │  Upload a how-to     │
│  code — the standard  │   │  recording; we       │
│  runbook.            │   │  transcode + caption │
└──────────────────────┘   └──────────────────────┘
```

- **Article** → existing editor at `/create` (unchanged).
- **Video** → new `/create/video` page with:
  - Drag-and-drop or file picker (accept `video/*`; 5 GB soft cap, configurable via `TB_VIDEO_MAX_BYTES`).
  - Title + summary fields.
  - Category + tags pickers (reused from the existing editor).
  - On submit: presigned PUT → `POST /api/videos` → redirect to `/p/{slug}?job={jobId}`, which polls / streams the job and swaps to the player when `status=ready`.

Picker state: after the first dismiss on either card, store the choice in `localStorage` so the next click can skip the picker; a small "Change kind" link brings it back. (Keeps power users fast; doesn't trap first-timers.)

---

## 5. Upload pipeline

1. Browser → `POST /api/upload/presign?kind=video&ext=mp4` → `{ key, url, headers }`. The presign route adds a `video/` prefix.
2. Browser → `PUT url` with the file bytes and progress events (XHR, not fetch, so we can read `upload.onprogress`). The upload UI shows percentage.
3. Browser → `POST /api/videos` with `{ title, summary, categoryId?, tags[], originalKey, originalName, bytes, mime }`. Response: `{ articleId, slug, videoId, jobId }`.

That Next route, inside one Prisma transaction:
- Creates an `Article` with `kind="video"`, `status="draft"`, `authorId = session.userId`, `slug = generated from title`.
- Creates a `Video` row, `status="uploading"` on insert then flipped to `queued` when the job is enqueued.
- Creates a `VideoJob` (job row + BullMQ enqueue to queue `video`) and returns the id.

If BullMQ is unavailable, the enqueue falls back to an in-process pipeline the same way `/api/upload/complete` does for docx jobs (spec 05 §0).

---

## 6. Transcode pipeline (Python, FastAPI)

Lives at `backend/src/techbase_ingestion/video/`.

### 6.1 Dependencies

- **ffmpeg** 6+ on `PATH` (Windows: `winget install Gyan.FFmpeg`; Linux: distro package). Verified at FastAPI startup; if missing, `/video/process` returns 503 and the worker fails the job with a clear message.
- **ffprobe** (ships with ffmpeg).
- No new Python packages for transcode — we shell out to ffmpeg and parse `ffprobe -show_streams -of json`.

### 6.2 Stage 1 — probe

```python
probe = subprocess.run(
  ["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", src_path],
  capture_output=True, text=True, check=True,
)
```

Produces `{ durationSeconds, width, height, videoCodec, audioCodec, bitrate }`. Fail fast if there is no video stream.

### 6.3 Stage 2 — transcode

We ladder to **three** HLS renditions (plus master). Scale on height; keep 16:9:

| Ladder | Height | Max video bitrate | Audio |
| ------ | ------ | ----------------- | ----- |
| 360p   | 360    | 800k              | 96k   |
| 720p   | 720    | 2.5M              | 128k  |
| 1080p  | 1080   | 5M                | 128k  |

A rendition is skipped when the source is shorter in that dimension. Example 720p call:

```
ffmpeg -i original.mp4 \
  -vf scale=-2:720 -c:v libx264 -preset veryfast -crf 22 \
  -maxrate 2500k -bufsize 5000k \
  -c:a aac -b:a 128k -ac 2 \
  -hls_time 6 -hls_playlist_type vod \
  -hls_segment_filename hls/720p/seg_%04d.ts \
  hls/720p/index.m3u8
```

After all ladder runs, emit `hls/master.m3u8` listing each variant with its BANDWIDTH + RESOLUTION. Also produce a single-file **download rendition** at 720p H.264 MP4 for the "Download MP4" button.

Progress is parsed from ffmpeg's `-progress pipe:2` lines (`out_time_ms`) and emitted as `{ stage: "transcode", rendition: "720p", percent }` SSE events.

### 6.4 Stage 3 — poster

```
ffmpeg -ss {duration*0.10} -i original.mp4 -frames:v 1 -q:v 2 poster.jpg
```

Take the frame at 10% of duration — nearly always past the intro/title card. Store as `poster.jpg` (JPEG, max 1280px wide via `-vf scale=1280:-2`).

### 6.5 Stage 4 — transcript (`faster-whisper`)

```python
from faster_whisper import WhisperModel

model = WhisperModel(MODEL_SIZE, device="auto", compute_type="auto")
segments, info = model.transcribe(audio_path, vad_filter=True, language="en")
```

Config:

- `TB_WHISPER_MODEL`: default `small.en` (~250 MB, fast on CPU). Options: `tiny.en`, `base.en`, `small.en`, `medium.en`, `large-v3`.
- `TB_WHISPER_DEVICE`: `auto` (picks CUDA if present, else CPU).
- Model cache: `C:\TechBase\models\whisper\` (configurable via `TB_WHISPER_CACHE`). First run downloads the model from Hugging Face; subsequent runs are offline.

Audio is extracted ahead of the Whisper call:

```
ffmpeg -i original.mp4 -vn -ac 1 -ar 16000 -c:a pcm_s16le audio.wav
```

Output:
- `captions.vtt` — WebVTT with one cue per Whisper segment (merged if under 1s apart).
- `transcript.json` — `[{ start, end, text, words?: [{ t, w }] }]` for the Transcript tab and future in-video search.

### 6.6 Stage 5 — persist

Inside one Prisma call from the Node worker (after FastAPI returns the final event):

```ts
await prisma.video.update({
  where: { id: videoId },
  data: {
    masterPlaylistKey, downloadMp4Key, posterKey, captionsKey, transcriptKey,
    durationSeconds, width, height, videoCodec, audioCodec,
    status: "ready",
  },
});
```

The original source file is kept for 90 days (pruned by a cron in spec 19 Observability §4, same pattern as version-retention) so the owner can re-transcode if we change the ladder.

### 6.7 Failure handling

- Any stage exception → `VideoStatus = "failed"`, `VideoJob.errorMessage` holds the ffmpeg/Whisper stderr tail (last 8 KB).
- Owner sees a "Processing failed" state on the article page with a Retry button (re-enqueues the job).
- Partial outputs are deleted if the job ends failed (we don't want half-renditions lingering in S3).

---

## 7. Playback page

Route: `app/(app)/p/[slug]/page.tsx` branches on `article.kind`:

```tsx
if (article.kind === "video") return <VideoArticlePage article={article} video={article.video!} />;
return <ProseArticlePage article={article} />;
```

### 7.1 `VideoPlayer` component

- `"use client"`, hydrates with `const Hls = await import("hls.js")`.
- Native HLS path for Safari (`video.canPlayType("application/vnd.apple.mpegurl")`).
- Mounts a `<track kind="subtitles" src={captionsUrl} srcLang="en" label="English" default>`.
- Keyboard: `Space` play/pause, `←/→` seek ±5s, `J/L` seek ±10s, `K` play/pause, `M` mute, `C` toggle CC, `F` fullscreen, `0–9` seek to %.
- Chrome: play/pause, time, scrubber with buffered-range fill, CC toggle, playback-rate menu (`0.5x…2x`), PiP, fullscreen.
- Emits progress to `POST /api/videos/{id}/watch` with `{ position, completed }` throttled to one write per 15 s and on `pause`/`ended`/`visibilitychange=hidden`.
- A "completed" ping fires at `position ≥ duration * 0.9`.

### 7.2 Layout

```
┌──────────────────────────────────┬────────────────────────┐
│ Breadcrumb + title + meta (24:15)│ Course playlist panel  │
│                                  │ (8 items, current hi-  │
│ ┌──────────────────────────────┐ │ lit, ✓ for completed)  │
│ │          VIDEO               │ │                        │
│ │                              │ │ ────────────────────── │
│ └──────────────────────────────┘ │ Stats panel:           │
│ Tag row                           │  Views / Likes / Avg   │
│ Tabs: Overview | Transcript |     │                        │
│   Attachments | Comments          │ [ Download MP4 ]       │
│                                   │ [ Share ]              │
└───────────────────────────────────┴────────────────────────┘
```

The **Transcript** tab renders `transcript.json`: clicking a segment jumps the player to that time via `player.currentTime = segment.start`; the active segment is highlighted as playback advances.

The **Attachments** tab shows any files uploaded to this article (new in v1; model reuses existing `IngestionJob.sourceFileKey` pattern, simplified).

The **Comments** tab reuses the article-notes surface (spec 11) but relabeled "Comments" for videos.

### 7.3 Playlist panel

- Only renders when the current article is a member of at least one `Course`. If multiple courses contain it, show the course chosen by `?course={id}` or the user's most recently opened.
- Each row: order number, title, duration, ✓ for completed, ▶ for currently playing.
- Clicking a row navigates to that item's slug with `?course={id}` preserved.

---

## 8. Courses

### 8.1 Create / edit

- `/admin/courses` lists courses with a create button.
- `/admin/courses/[id]` edits one: title, description, cover, and a drag-reorderable list of items.
- Items are added by searching articles (existing article picker; filter to kind=video as an option).

### 8.2 Progress

- A client calls `POST /api/courses/{id}/progress` with `{ itemId, action: "opened" | "completed" }`.
- "completed" is set server-side when a `VideoWatch` crosses the 90% threshold; the article-opened ping only sets `lastItemId`.

### 8.3 Course page `/courses/{slug}`

- Hero with cover + title + description.
- Ordered list of items with per-user ✓.
- Primary CTA: "Resume" (opens `lastItemId`) if any progress exists, else "Start".

---

## 9. API surface

Next routes:

| Method | Path                                      | Purpose |
| ------ | ----------------------------------------- | ------- |
| POST   | `/api/upload/presign?kind=video`          | Return `{ key, url, headers }` for PUT. |
| POST   | `/api/videos`                             | Create Article+Video+VideoJob, enqueue. |
| POST   | `/api/videos/{id}/cancel`                 | Cancel a queued/processing job, delete partial outputs. |
| POST   | `/api/videos/{id}/retry`                  | Re-enqueue a failed job. |
| POST   | `/api/videos/{id}/watch`                  | `{ position, completed? }` throttled progress beacon. |
| POST   | `/api/videos/{id}/like`                   | Toggle a like. |
| GET    | `/api/jobs/{id}/stream`                   | Shared SSE route (existing); emits the same stage events. |
| POST   | `/api/courses`                            | Create course (admin). |
| PATCH  | `/api/courses/{id}`                       | Rename / reorder items (admin). |
| POST   | `/api/courses/{id}/items`                 | Add article to course. |
| DELETE | `/api/courses/{id}/items/{itemId}`        | Remove item. |
| POST   | `/api/courses/{id}/progress`              | Record open / completion. |

FastAPI endpoints:

| Method | Path                       | Purpose |
| ------ | -------------------------- | ------- |
| POST   | `/video/process`           | SSE pipeline; input `{ videoId, originalKey }`, streams stage events, writes outputs to S3. |
| GET    | `/healthz`                 | Reports `ffmpeg_version`, `whisper_model`, `whisper_device`. |

---

## 10. Observability

- OTel spans: `video.enqueue` → `video.job` → `video.probe` / `video.transcode.{rendition}` / `video.poster` / `video.transcript` / `video.persist`, linked by W3C `traceparent` on the SSE request.
- `VideoJob.trace`: `{ stages: [{ stage, durationMs, detail }], totalMs }`, same shape as `IngestionJob.trace`.
- ffmpeg stderr tail stored on `VideoJob.errorMessage` for failed jobs (truncated to 8 KB).
- Grafana (Tempo) dashboard addition: "Video processing" row showing p50/p95 per stage, keyed by rendition.

---

## 11. Security & permissions

- Per-page access (spec 12) applies unchanged. `canReadArticle(user, article)` runs before any `Video` details leave the server.
- Playback URLs: v1 uses direct SeaweedFS URLs because the bucket is on localhost and not reachable from the internet. **If the deploy ever opens public access**, playback moves behind a `/api/videos/{id}/segment` streaming proxy that re-checks permissions per request; this is tracked as an open question below, not v1 scope.
- Upload size limit enforced at both presign (rejects `bytes > TB_VIDEO_MAX_BYTES`) and the FastAPI probe stage (second check against actual file size).
- Comments reuse the existing `ArticleNote` model — same CSRF + role checks.

---

## 12. Rollout phases

| Phase | What | Branch | Owner-visible? |
| ----- | ---- | ------ | --- |
| 1 | Schema + migration + create-kind picker + upload UI + stub `/p/{slug}` video page (just source MP4) | `feat/videos` (this spec) | Yes — can upload and watch unprocessed MP4 |
| 2 | FastAPI `/video/process` with probe + transcode stages; HLS playback wired | same branch | Yes — adaptive bitrate works |
| 3 | Poster + transcript stages; CC toggle; Transcript tab | same branch | Yes — captions work |
| 4 | Courses model + admin + playlist sidebar on video pages | same branch | Yes — course UX complete |
| 5 | Likes, comments (reuse notes), CSV/analytics tie-in | follow-up branch `feat/videos-engagement` | Yes |
| 6 | Caption editor, multi-language, retention cron for originals | follow-up branch `feat/videos-caption-editor` | Partial |

Each phase is one or more commits on its branch; merge after review at the phase boundary.

---

## 13. Open questions

1. **In-app caption editor**: is phase 6 soon enough, or do Ops want to fix mis-transcribed command names on day one? If day-one, bump into phase 3.
2. **Chapter detection**: v1 is manual entry. Automated detection via silence + scene-change heuristics is tempting but noisy; wait for user demand.
3. **Embedding videos in prose articles**: not in v1. A prose article references a video by linking to `/p/{slug}` — fine for now. A native embed block is a BlockKind addition for a later spec.
4. **GPU transcode**: libx264 on CPU is fine for the server's throughput (one video processed at a time). If we ever need concurrent jobs, we move to NVENC / QSV behind an env flag.
5. **Public playback (internet)**: if TechBase ever exits the LAN, we need the per-request proxy (§11). Tracked here; not scoped to v1.
6. **Download rendition quality**: 720p MP4 is a compromise between bandwidth and sharpness. Confirm with Ops after they watch a few — bump to 1080p if the use case is training videos with on-screen text.

---

## 14. Testing

- `backend/tests/video/test_probe.py`: parses a fixture ffprobe output.
- `backend/tests/video/test_transcode.py`: runs ffmpeg on a 10-second generated-color fixture; asserts master.m3u8 lists the expected variants.
- `backend/tests/video/test_transcript.py`: Whisper stub returning a fixed segment list; asserts WebVTT shape.
- `frontend/__tests__/video-player.test.tsx`: mocks `hls.js`; asserts keyboard bindings and progress-throttle math.
- Playwright (later): upload a tiny fixture video, wait for `status=ready` via the SSE route, assert the player renders and the poster appears.

---

## 15. Risks

- **ffmpeg install drift**: user needs ffmpeg on PATH. Docs/pilot/go-no-go.md picks this up as a pre-flight check. Add `techbase check` command to the control panel (lists ffmpeg + whisper model status).
- **Whisper first-run download** (~250 MB for `small.en`): downloaded on the FIRST transcode, not at service start, so the first video job is slow. Mitigation: `techbase prewarm-whisper` command in the control panel.
- **Disk pressure**: HLS output is 1.5–2× source size at the default ladder. Monitor SeaweedFS volume; prune originals after 90 days.
- **Browser cache on captions.vtt**: editing a caption produces a new file at the same key; must either version the key (e.g. `captions.v2.vtt`) or send `cache-control: no-cache`. v1 picks versioned keys stored on `Video.captionsKey`.
