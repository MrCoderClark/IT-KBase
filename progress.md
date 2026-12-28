# TechBase — Progress Tracker

> Living document. Update on every meaningful change. Keep entries terse — one line each. Link to specs/PRs rather than restating them.

Last updated: 2026-12-28 (spec 25 shipped: public article cache clears 1k rps)

Build order for what is left: [Docs/suggested-order.md](Docs/suggested-order.md). Check an item there when it ships, and move the matching line in this file.

Legend: `✅ done` · `🟡 in-progress` · `⬜ todo` · `⛔ blocked` · `🧪 experimental`

---

## 0. Milestones

| # | Milestone                           | Target        | Status |
|---|-------------------------------------|---------------|--------|
| M0 | Foundations: specs + repo scaffold | Week 1        | ✅ (external Postgres/Redis/S3; no in-repo compose) |
| M1 | Article detail view matches mock   | Week 3        | ✅ |
| M2 | Create / edit article (manual)     | Week 4        | ✅ |
| M3 | Word/PDF ingestion → draft article | Week 6        | ✅ (OCR deferred; OTel dashboards → M7) |
| M4 | Search, categories, tags           | Week 7        | ✅ |
| M5 | Auth, roles, admin console         | Week 8        | ✅ (OIDC/SAML/orgs deferred) |
| M6 | Analytics, feedback, versioning    | Week 10       | ✅ |
| M7 | Hardening, a11y audit, perf        | Week 11       | 🟡 (1k rps cleared via nginx front door — spec 25; Prometheus metrics later) |

---

## 1. Foundations (M0)

- ✅ Capture product mock (`Docs/mocks/TechBase Windows Knowledge Article.png`)
- ✅ `claude.md` — AI agent guide
- ✅ `progress.md` — this file
- ✅ `Docs/specs/00-overview.md` — vision, personas, principles
- ✅ `Docs/specs/01-architecture.md` — system diagram, services, deploys
- ✅ `Docs/specs/02-design-system.md` — tokens, components, motion, voice
- ✅ `Docs/specs/03-data-model.md` — entities, Redis layout, Postgres schema
- ✅ `Docs/specs/04-features.md` — feature-by-feature behavior
- ✅ `Docs/specs/05-ai-ingestion.md` — upload → structured article pipeline
- ✅ `Docs/specs/06-api.md` — HTTP contracts between Next.js and Python
- ✅ `Docs/specs/07-security.md` — authn/z, data handling, compliance
- ✅ `Docs/specs/08-roadmap.md` — milestone detail and risks
- ✅ `Docs/specs/adr/0001-server-managed-sessions.md` — opaque Postgres sessions, Next.js BFF, 60s assertion to FastAPI, login wall with a per-article public flag
- ✅ `Docs/specs/adr/0003-stack-choices.md` — locked stack (Next.js ≥ 16.4.3, FastAPI, Prisma 6, …). Checked 2026-10-29.
- ✅ Scaffold `frontend/` (Next.js 16, React 19, Tailwind v4, Turbopack, TS strict)
- ✅ Scaffold `backend/` (Python 3.12, uv) — package only; FastAPI entry not wired yet
- ✅ Root `.gitignore` covering Python caches, venvs, env files, OS/editor cruft
- ✅ `backend/` → FastAPI skeleton (`/healthz`, `/readyz`, `/docs`, structlog JSON, Pydantic Settings, pytest + ruff config, 4 smoke tests)
- ✅ Docker, Redis, SeaweedFS (S3-compat) already running externally — no compose file needed in-repo yet
- ✅ CI: lint + typecheck + test on PR (web + python). `.github/workflows/ci.yml`. Local checks passed 2026-10-29.
- ✅ Generate TS client from Python OpenAPI → `frontend/lib/api/generated/ingestion.ts`. `pnpm gen:types` + CI drift check. Checked 2026-10-29.
- ✅ Prisma schema (`frontend/prisma/schema.prisma`) matching `03-data-model.md`; pinned to Prisma 6 (v8 RC CLI dropped `migrate`)
- ✅ `/kb` and `/kb/[slug]` read from Postgres; seed loads 4 users, 7 categories, tags, and articles from `prisma/seed.ts`
- ✅ Seed data: 20 articles across Windows, Linux, M365, Networking, Security, AD, Integrations. Checked 2026-10-29.

---

## 2. Web app (M1 → M2)

### Shell & navigation
- ✅ Design tokens wired to Tailwind v4 (`@theme inline` in `globals.css`)
- ✅ Dark sidebar + light canvas layout (per mock)
- ✅ Brand mark (isometric cobalt polyhedron) + wordmark
- ✅ Primary nav (Home, Knowledge Base w/ lists, Categories, Tags and page tree, Snippets, Courses, AI Assistant), then Manage (Analytics, collapsible Admin). Create is the top-bar New button; Import is the sidebar card.
- ✅ Upload CTA card (bottom of sidebar) with gradient treatment. Hidden, with AI Assistant and Import, unless the role can create an article. Analytics stays reviewer and admin.
- ✅ Article lists, search, the page tree, and a direct link follow the role. A reader sees published articles. An admin also sees archived articles.
- ✅ Home: featured article (most opened this week, else newest, else your draft), Ask TechBase, topics with artwork, five newest articles, and videos with watch progress. Mock: `Docs/mocks/techbase-v2-home.png`.
- ✅ Top bar: layout + bell + theme toggle; search opens the command palette. Avatar menu with Profile / shortcuts / security / sign out + Gravatar. Checked 2026-10-28.
- ✅ Light / dark theme toggle (persists in `localStorage`, no FOUC via pre-paint script)
- ✅ Command palette (`cmdk`): `Ctrl+K` and the top-bar search find articles by title, category, and tag, and jump to Home, Knowledge Base, Create, Categories, and Tags
- ✅ Command palette actions (create, import, theme, shortcuts, analytics) and recent 10 articles
- ✅ User menu: Profile, Keyboard shortcuts, Security, Sign out; Gravatar identicon (or photo) for account email. Checked 2026-10-28.
- ✅ Notifications panel: unread badge, list, mark read / mark all. Import-complete and review-requested emit; mention seeded. Checked 2026-10-28.

### Article detail view
- ✅ Breadcrumbs (`Knowledge Base > Articles`)
- ✅ Topic cover (category, h1 title, summary, metadata row) with Ask, Share, Edit, and an overflow menu (add child, print or save as PDF, delete)
- ✅ Steps as a checklist with saved progress; "It didn't work" sends the step to the assistant
- ✅ Markdown lists and code left in imported prose render as lists and code
- ✅ An admin can delete an article from the list or the article page. Delete asks for confirmation, then removes the article and its versions. Child pages stay.
- ✅ In-article table of contents (top of the right rail, IntersectionObserver active tracking)
- ✅ Section renderers: Overview, Prerequisites (checklist), Steps (numbered badges), Verification, Troubleshooting, Related
- ✅ Callout component (Info, Important, Warning, Success) — 4 variants, left-border tinted panels
- ✅ Code block with copy affordance (dark `#0B1220`, monospace, language label)
- ✅ Right rail: Details, view trend, Related (same category, then other published articles), Was-this-helpful (300px)
- ✅ Article types (`lib/types/article.ts`) and seed data (`lib/seed/articles.ts`)
- ✅ Minimal All Articles page (`/kb`) linking to seed article
- ✅ Keyboard shortcuts: `e` edits, `g a` / `g h` / `g i`, `?` lists them. Ignored while typing or a dialog is open
- ✅ Article shortcuts: `s` share (copy link), `p` print, `j`/`k` next/prev section. Checked 2026-10-27. `g n`, `t`, `[`/`]` remain later

### Browse / list
- ✅ All Articles table (compact density, sortable columns, dropdown filters, search, 11 seed articles)
- ✅ My Drafts (`/kb/drafts`, Joe Clark's drafts) and Recently Updated (`/kb/recent`, not archived)
- 🟡 Shared With Me (`/kb/shared`) is an empty state until review requests exist
- ✅ Sidebar counts for All Articles, My Drafts, Shared, and Recent come from Postgres
- ✅ Category and tag indexes (`/categories`, `/tags`) and filtered article lists (`/categories/[slug]`, `/tags/[slug]`); chips link through

---

## 3. Authoring (M2)

- 🟡 Draft editor at `/create` and `/kb/[slug]/edit` — template sections, TipTap section nodes, metadata rail, Save writes a new `ArticleVersion`
- 🟡 TipTap for overview body and step body, with bold, italic, and lists saved as HTML
- ✅ TipTap custom nodes (checklist item, step, callout, code block) match the read view. Checked 2026-10-27 on Reset Local Admin Password edit.
- ✅ Reader preview dialog from the editor (same header/TOC/content as `/kb/[slug]`). Article title promoted to the main column. Checked 2026-10-27.
- ✅ Autosave: 10s debounce + blur/pagehide flush to Postgres, `localStorage` mirror, Autosaved chip. In-place for drafts; `wip` draftVersion for published. Redis later. Checked 2026-10-27.
- ✅ Publish checklist (title, category, 1+ tag, summary, ≥1 step) with minor or major bump; status dropdown cannot publish on its own
- ✅ Edit entry points: article header, Quick Actions, and an Edit link on each All Articles row
- ✅ Save bumps the minor number (`1.2` → `1.3`); Publish offers minor (same bump) or major (`1.2` → `2.0`)

---

## 4. Ingestion (M3)

- ✅ `/import` accepts one `.docx` or `.pdf` up to 25MB. A scanned PDF page is noted and not read. OCR is later.
- ✅ S3 presigned-upload flow. The browser PUTs the file. `TB_S3_*` lives on the Python service. Checked 2026-10-27: `Scan_To_Network_Share.docx` landed in the `uploads` bucket.
- ✅ `POST /ingest` reads that object, returns `jobId` and the draft. Next saves the article and links the job. Checked on `/kb/scan-to-network-share` (draft, overview, eight steps).
- ✅ Ingest pipeline on Inngest (spec 23): `POST /api/upload/complete` sends `ingest/document.requested`; Python `ingest.process` runs authorize → parse → segment → extract → validate → finalize-event; TS `ingestFinalize` writes the article and publishes the terminal SSE. BullMQ `ingest` queue removed on `feat/inngest-ingest-assistant`.
- ✅ Live progress via SSE (parsing → segmenting → extracting → validating → done). Python writes to `jobs:{jobId}:events` Redis stream at each Inngest step boundary; `/api/jobs/{jobId}/stream` tails it. Byte-identical UX to the Phase-1 BullMQ path.
- ✅ Word parse returns a draft and the editor opens. A numbered procedure becomes steps and keeps pictures with the step.
- ✅ Python: DOCX parser (`POST /v1/parse/docx`, headings → sections). Service starts on port 8080 (`auth-py` is a path dependency).
- ✅ Python: PDF parser (`POST /v1/parse/pdf`, pdfplumber) + `/ingest` for stored PDFs. Picture/scanned pages noted in Overview; scan-only PDFs refused. Checked on `feat/pdf-ingest`.
- ✅ Unstructured fallback when python-docx / pdfplumber raise: partition → assemble draft, `lowFidelitySource` + warning, continue pipeline. Checked on `feat/ingest-unstructured`. OCR deferred.
- ✅ Segmenter: H1/H2 opens a segment with `candidateKind` suggestion; attached as `ingestSegments` on the parser draft; extract prompt + artifacts consume it. Checked on `feat/ingest-segmenter`.
- ✅ `KBExtractor` Protocol + `OpenAICompatibleExtractor` + `FakeExtractor` (`backend/extractors/`). Parse/ingest calls `get_extractor().structure`. A section the text does not support stays empty; invalid JSON gets one repair, then the parser draft is kept. Checked on `feat/kb-extractor`.
- ✅ Python: one repair pass on invalid structure JSON + post-extract validate (title/sections/images/callouts); low-confidence parser fallback + `succeeded_with_warnings`. Checked on `feat/ingest-validate`.
- ✅ Progress events on Redis stream `jobs:{id}:events`: Python Inngest steps write boundary events via `backend/ingestion/progress.py`; TS `ingestFinalize` appends the save progress + terminal `done`; `ingestOnFailure` appends `failed` on exhausted retries.
- ✅ Observability: per-stage timings on the job (`IngestionJob.trace`) and on the import stepper. Checked 2026-10-27. ✅ OpenTelemetry spans + W3C `traceparent`. ✅ Local Tempo + Grafana ingest dashboard (`infra/otel/`, `Docs/specs/19-observability.md`). Prometheus metrics later.
- ✅ Artifact bundle: `uploads/{yyyy}/{mm}/{jobId}/artifact.json` + source copy with 7-day Expires; LLM prompt/response when used; `uv run ingest replay {jobId}`. Checked on `feat/ingest-artifacts`.

---

## 5. Search & taxonomy (M4)

- ✅ Postgres FTS. `Ctrl+K` and the article list search title, summary, tags, and the current version's text, and show a short snippet. Category, status, and updated-within also narrow FTS when passed. Checked on `:3001` as Joe Clark: "net user" found the local administrator article from the command in the steps, and "BitLocker" ranked the BitLocker article ahead of the password article that only mentions it in troubleshooting. Semantic search is later.
- ✅ `Ctrl+K` palette. An empty query lists the last 10 articles this person opened or edited, then actions (create, import, theme, keyboard shortcuts, analytics for a reviewer) and pages. Typing still searches article text and filters those actions and pages by name. Closing the palette clears the query. Checked on `:3001` as Joe Clark: Recent led with the local administrator article, "dark" switched the theme and the top bar followed, and "bitlocker" still opened on the BitLocker article. Theme was put back to light.
- ✅ Facets: category, status, updated-within on `/kb` (URL) and FTS. Checked 2026-10-28. Tag facet still open.
- ✅ Public category and tag browse pages (index + filtered article list)
- ✅ Category admin: create, rename, merge, color, delete-when-empty. Checked 2026-10-28 on `/categories`.
- ✅ Tag admin: create, rename, merge, delete-when-empty. Checked 2026-10-28 on `/tags`.
- ✅ Related articles: FTS rank (title/tags/summary) with same-category boost; category/library fill for shortfalls. Checked 2026-10-28. Embeddings and curated links still later.

---

## 6. Auth & admin (M5)

Decision: `Docs/specs/adr/0001-server-managed-sessions.md`. The app requires a login. A published article may be marked public and read without a session. Login, logout, password reset, the public read view, and the FastAPI assertion check are in.

Phase A:

- ✅ `auth/web` password, session, recovery, and assertion helpers (no TechBase imports). `auth/py` verifies the same 60-second HMAC token. Second-app install steps are in `auth/web/README.md`
- ✅ Postgres `auth` schema (`identity`, `session`, `email_token`, `login_attempt`, `audit_event`) and `User.identityId` — migration `20261014173850_auth_schema` applied and the Prisma client regenerated
- ✅ Password login, `__Host-tb_session` cookie, logout, and revocation. Signed in as Joe Clark on `:3001`, then signed out; `/` returns to `/login`. Session clock uses `connection()` so prerender does not call `new Date()`
- ✅ Password reset and email verification. One-time links. Resend accepted a reset for `joe.clark@techbase.local` (2026-10-14, server log `[auth] sent`). That address is not a real inbox. Next reads `RESEND_API_KEY` and `EMAIL_FROM` from `frontend/.env`, not the backend env file. zxcvbn ≥ 3 (brand dictionary) and HIBP range check on reset and admin create; policy hint on those forms. Checked 2026-10-28.
- ✅ Next.js gate redirects unsigned visitors to `/login`. Forgot, reset, and verify sit outside that gate. A published public article is the exception
- ✅ `Article.visibility` (`private` default). Joe Clark (admin) checked Public link on the BitLocker article and saved. Signed out, `/kb/windows-11-bitlocker-recovery-process` showed the public view (no sidebar, no edit, no related links). `/kb/servicenow-incident-integration` redirected to `/login?next=...`. Signed Joe back in
- ✅ FastAPI `GET /v1/principal` requires the 60-second HMAC assertion or an `sv_` service credential. Health stays open. Pytest 11 passed, including a token minted by `auth/web`
- ✅ Role checks from `07-security.md` on save, category admin, and the editor. Signed in as Sarah Kim (author) on `:3000`: no Admin nav, no Publish button, status is Draft or In Review, and her published article refused the editor. FastAPI repeats the same capability matrix in `backend/policy.py` on ingest and parse. Checked 2026-10-28.
- ✅ Auth audit events and login rate limit (5 / 10 min, per IP and per email). Failures, successes, and lockouts append to `auth.audit_event`. The login page says to wait when the limit is hit. Admin list on `/admin/audit`. Checked 2026-10-28.
- ✅ Tests (2026-10-14): `pnpm exec tsx --test` for session, recovery, login, and assertion from `frontend/` — 14 passed. Backend `uv run pytest`: 11 passed. Second-app install steps are in `auth/web/README.md`

Phase B:

- ✅ MFA and recovery codes. Optional authenticator. Setup shows a QR code the authenticator app scans; the setup key is behind “Can't scan?”. A correct password with MFA on goes to `/login/mfa` and the session cookie is set only after a 6-digit code or a recovery code. Ten one-time codes are shown once; the page clears them when the user confirms they are saved. Checked on `:3001` as Joe Clark: enroll, second step, then turn it off with a recovery code so the seed login is password-only again. The QR image for a normal account decodes back to the authenticator link. Migration `20261014211000_auth_mfa` is applied. `AUTH_MFA_KEY` lives in `frontend/.env` and is not committed.
- ✅ Passkeys are a separate sign-in. Security has “Add a passkey”; the login page has “Sign in with a passkey”. Success sets the same session cookie and does not ask for an authenticator code. Checked on `:3001`: a passkey was created with Windows Hello, then sign-out and “Sign in with a passkey” opened the app. Migration `20261014223000_auth_passkey` is applied. `AUTH_WEBAUTHN_RP_ID` and `AUTH_WEBAUTHN_ORIGIN` are in `frontend/.env` and are not committed.
- ⬜ Finer permissions and organizations. OIDC (Entra ID, Google Workspace) and SAML
- ✅ Users admin. Add an account, edit a name or email, change a role, turn sign-in off, and delete. A new password follows the reset rules. Delete asks for the email and reassigns articles to the acting admin. Self and last-admin changes are refused. Invite by email is later. Checked on `:3001`: added Casey Nguyen, renamed them, then deleted the account. Seeded users are unchanged.
- ✅ Settings. An admin can set the accent, an optional logo URL, how long versions are kept, and allowed email domains. The signed-in shell uses the accent. Sign-in is unchanged. Checked on `:3001`: a teal accent and 90-day retention saved, the Save button used that color after refresh, then both were put back to the defaults. Migration `20261015160000_site_setting` is applied. Version retention: daily cron + Run retention now; current/draft kept. Checked 2026-10-29.
- ✅ Security headers. Next.js 16 `proxy.ts` sets HSTS, CSP (nonce + theme sha256 + strict-dynamic), Referrer-Policy, Permissions-Policy, nosniff, and X-Frame-Options DENY. Public `/kb` rewrite kept. Checked 2026-10-28.
- ✅ Integrations shell. `/admin/integrations` saves enable + config for ServiceNow, Jira, Teams, and Slack; Test records a stub attempt. Live calls wait. Migration `20261028210000_integration_setting`. Checked 2026-10-29.
- ✅ Slack publish webhook. Real Test + post on Publish when enabled. Checked 2026-10-29.
- ✅ Modular integrations UI. Templates + DB instances; Add / Configure dialogs; Generic webhook; publish fan-out. Brand marks for Slack/Teams. Migration `20261029140000_integration_instances`. Checked 2026-10-29.
- ⬜ Row-level permissions on drafts beyond the role matrix

---

## 7. Feedback, analytics, versioning (M6)

- ✅ Thumbs up/down + optional comment. One vote per person per article each week. A reviewer reads the notes on the article and on Analytics. Checked on `:3001` as Joe Clark: a helpful vote on BitLocker raised the count from 156 to 157, saved the comment, and blocked another vote until Oct 26. The same vote is on Analytics.
- ✅ View counting. One open per signed-in user per UTC day, or per anonymous browser on a public article, adds 1 to `Article.views`. A second open the same day does not. The count does not change the article's updated time, and history does not count. Checked on `:3001` as Joe Clark: Defender went from 54 to 55, DHCP scope exhaustion from 12 to 13, and a reload stayed at 13. Both still show Oct 14 in the article list. An anonymous open of public BitLocker counted once (1893 to 1894); a second open and a private article without a session did not. Redis HLL is later.
- ✅ Article analytics. A reviewer or admin sees the last 30 UTC days and the helpful ratio on the article. The series is daily unique opens, so it does not add up to the lifetime view total. Checked on `:3001` as Joe Clark: Defender showed 1 view on Oct 19 and 55 lifetime views, with 100% helpful (3 of 3). The global dashboard is later.
- ✅ Global analytics dashboard. A reviewer or admin sees status counts, unique opens in 7 and 30 days, the top five articles by lifetime views, and published or in-review articles not updated in 12 months. Checked on `:3001` as Joe Clark: 12 articles (9 published, 1 in review, 2 drafts, 0 archived), 8 unique opens in both windows, Active Directory at the top with 2,103 views, and no article older than 12 months.
- ✅ Version history. Spec is `Docs/specs/09-version-history.md`. A reviewer or admin can read an older version and compare sections in order. An admin restores a version as a new current row; older rows stay. Checked on `:3001` as Joe Clark: restored DNS cache 1.6 as 1.8, then restored 1.7 as 1.9 so the live article matches the text that was current before the check.

---

## 7b. Confluence-like features

These turn TechBase from a flat article list into a structured knowledge system. Build in order — each depends on the previous.

| # | Feature | Spec | Status |
|---|---------|------|--------|
| 1 | **Version history** | `09-version-history.md` | ✅ History list, read older version, section compare, restore |
| 2 | **Page tree** | `10-page-tree.md` | ✅ Sidebar tree, breadcrumbs, Add child, nest/reorder, promote to root, delete blocked with children. Checked 2026-10-28 |
| 3 | **Field notes** | `11-article-notes.md` | ✅ Post and delete checked on an article. Replies and @mentions wait |
| 4 | **Per-page permissions** | `12-per-page-permissions.md` | ✅ Inherit / library / role_floor; enforced on detail, lists, tree, search. Checked 2026-10-28 |

Next (build): Prometheus golden signals, or field-note replies/@mentions. Optional: signed-in Lighthouse TBT, `tb_csrf`.

---

## 7e. Inngest workflow engine (ADR 0005)

| Phase | Scope | Status |
|-------|-------|--------|
| 0 | Self-hosted dev-server docker-compose + TS/Py SDKs wired with smoke `test/ping` functions | ✅ Merged in PR #130 (`feat/inngest-infra`) |
| 1 | Video pipeline on Inngest: download → probe → transcode_hls → transcode_mp4 → poster → transcript → finalize, with step durability + resume-on-crash, dual-path behind `INNGEST_VIDEO_PIPELINE` (spec 21) | ✅ Merged in PR #131 (`feat/inngest-video-pipeline`) |
| 1b | Decommission `TechBase-VideoWorker` + BullMQ `video` queue | ✅ On `chore/decommission-video-bullmq`: BullMQ queue/worker/`run-job` + `INNGEST_VIDEO_PIPELINE` flag removed; Inngest is the only path. `pnpm tsx scripts/drain-video-queue.ts` drains the stopped queue; `techbase.ps1` + claude.md stripped of `TechBase-VideoWorker`; operator uninstalls the service by hand (`sc.exe delete TechBase-VideoWorker`) |
| 2 | Ingest + Assistant pipelines on Inngest, decommission `TechBase-IngestWorker` / `TechBase-AssistantWorker` (spec 23) | ✅ Merged in PR on `feat/inngest-ingest-assistant`: Python `ingest.process` 6-step function + TS `ingestFinalize` / `ingestOnFailure` / `assistantReindex` wired; BullMQ `ingest` + `assistant-index` queues/workers + `lib/ingestion/run-job.ts` deleted; `techbase.ps1` + claude.md stripped of the two worker services; `pnpm tsx scripts/drain-bullmq-queues.ts` drained both queues; `sc.exe delete` of `TechBase-IngestWorker` / `TechBase-AssistantWorker` / `TechBase-VideoWorker` done on the box (2026-12-24). |
| 3 | Observability: admin panel for stuck/failed jobs, OTEL wiring, runbook (spec 24) | ✅ On `feat/inngest-admin-observability`: `/admin/inngest` lists failed + stuck ingest / video rows with admin-only Retry buttons (resets the row, re-sends the Inngest event with a `retry-${ms}` suffix, deep-links the dev UI via `lastInngestEventId`). Pure `stuckStatus` helper (`lib/inngest/stuck.ts` + unit tests) drives the derived `stuck` badge. OTEL spans added on `ingestFinalize` + `assistantReindex`; retries emit `ingest.retry` / `video.retry` spans. Runbook at `Docs/runbooks/inngest.md` covers stuck-job / dev-server-down / lost-SSE. No new audit DB (deferred — see Q2 note below). |

---

## 7d. Snippets (code + notes)

New content kind alongside Article: a lighter object for one-liners, running notes, and multi-file code snippets (snipit.io-style). Private by default; same taxonomy and auth matrix as articles.

| # | Feature | Status |
|---|---------|--------|
| 1 | **Data layer** — `Snippet`, `SnippetFile`, `Collection`, `SnippetTag` models + `SnippetVisibility` enum; migration `20261214120000_add_snippets`; FTS searchVector + triggers; seed (3 collections, 8 realistic IT snippets) | ✅ Merged in #116 |
| 2 | **List, view, create, edit** — `/snippets`, `/snippets/new`, `/snippets/[slug]`, `/snippets/[slug]/edit`; multi-file form; language chip per file; copy; visibility (private / library / public) | ✅ Merged in #116; row-icon fix in #117 |
| 3 | **Collections** — `/collections`, `/collections/[slug]`; create/edit/delete per owner; snippet count badges | ✅ Merged in #116 |
| 4 | **Sidebar + Ctrl+K** — Snippets top-level nav (peer of Knowledge Base); All Snippets / New Snippet / Collections children; palette gains Create snippet action and nav entries | ✅ Merged in #116 |

Later: Snippet FTS inside Ctrl+K search (currently palette searches articles only), AI Assistant retrieval over snippets, import from Gist, syntax highlighting (currently plain monospace — Shiki upgrade would reuse existing code-block pattern).

---

## 7c. AI Assistant (`20-ai-assistant.md`)

Sidebar link `/assistant` open to every signed-in role (Q1). Spec drafted 2026-11-02.

| Phase | Scope | Status |
|-------|-------|--------|
| AI-1 | Ask the KB: hybrid retrieval (FTS + pgvector), cited answers, command finder, error-code boost, gap logging; readers included | ✅ **Merged.** Write path: pgvector, `ArticleChunk`, `POST /assistant/embed`, chunker/indexer/`assistant-index` worker/`assistant:backfill`. Read path: hybrid RRF retrieval (`retrieval.ts`, recall verified on seed), `POST /assistant/answer` (streaming `KBAnswerer` + citation/command post-validation), `AssistantConversation`/`AssistantMessage`/`KnowledgeGap` models + migration, `POST /api/assistant/messages` SSE route (retrieve→bundle→stream→persist→gap log), per-user rate limit, thumbs feedback, `/assistant` page (streaming answer card, citation chips, Sources rail, Not-in-KB → draft/request), sidebar opened to readers, Ctrl+K "Ask AI" command-palette scope, conversations history API (`GET`/`DELETE /api/assistant/conversations[/:id]`, soft delete via `deletedAt`) + history UI (New/History on `/assistant`, revisit a past conversation, two-step delete). **Remaining (nice-to-have):** live browser demo |
| AI-2 | In-article panel, ELI-L1, guided troubleshooting | ✅ **Done.** Scope (merged): `retrieveChunks(articleIds[])` + `resolveArticleScope` (article + lexical related). Panel (merged): shared `thread.tsx` (streaming hook + answer UI), `AskArticlePanel` sheet (scoped thread, ELI-L1, article suggestions) in the article actions row, `a` opens it / `g s` → assistant, `sheet` restyled. A6 (`feat/assistant-guided-troubleshooting`): deterministic `troubleshooting.ts` (keyword-match a failed step to its callout, unit-tested) + `GuidedTroubleshooter` checklist as a "Troubleshoot" tab in the panel (worked/didn't-work, surfaces matching callout, hand-off to Ask). |
| AI-3 | Authoring copilot: draft from prompt/ticket, tidy, missing-section, duplicate, risky-command | ✅ **Done.** Slice 1 (`feat/assistant-copilot-checks`, merged): deterministic editor checks B4 + B6 — `copilot-checks.ts` (`missingSections` flags empty canonical sections; `riskyCommands` scans step/verification code blocks for destructive patterns, unit-tested) surfaced as a read-only "Copilot checks" panel in the editor rail (suggestions only). Slice 2 (`feat/assistant-duplicate-check`): B5 overlap check — `checkDuplicates` server action (Prisma FTS over published articles from the live draft, gated by `filterOpenArticleIds`, published-only so it leaks nothing) + pure `draftSearchText` (unit-tested, reuses `relatedSearchText`) surfaced as an on-demand "Overlap check" in the editor rail (lists readable published articles to link/merge). Slice 3a (`feat/assistant-draft-from-notes`): B2 draft-from-notes — backend `drafter.py` (`KBDrafter`/`OpenAICompatibleDrafter`/`FakeDrafter`/`get_drafter`, ASSISTANT_* model, `_WrittenDraft` validate + one repair → `ParsedDraft`, pytest), `POST /assistant/draft` (author+ / service, 502/503), BFF `POST /api/assistant/draft` (author gate + rate limit + assertion), editor "Draft with Copilot" dialog → `parsedToDraft` fills the editor (author reviews/saves; model never writes the DB). OpenAPI regenerated. Slice 3b (`feat/assistant-draft-from-prompt`): B1 generative draft-from-prompt — `DraftRequest`/`prompt` mode in `drafter.py` (writes a runbook from the instruction + category/tag hints, marks unknowns `TODO:`, doesn't invent IDs/commands; pytest), `DraftBody` gains `prompt`/`categories`/`tags` + per-mode `model_validator`, dialog gains a Prompt/Notes toggle and passes the editor's taxonomy. OpenAPI regenerated. Slice 4 (`feat/assistant-tidy-draft`): B3 tidy — `drafter.tidy()` + `TidyRequest`/`TidyResult`/`_WrittenTidy` (rewrites to house voice/canonical sections keeping facts, proposes a category + ≤6 tags mapped back to slugs from existing taxonomy only, invented ones dropped; pytest), `POST /assistant/tidy` (author+/service), BFF `POST /api/assistant/tidy` (resolves taxonomy server-side, authoritative), `editorDraftToText` (pure, unit-tested) serializes the draft, `TidyReviewDialog` shows the tidied preview + proposed summary/category/tags as an **accept-only** review (Apply replaces content + applies taxonomy; model never writes the DB). OpenAPI regenerated. |
| AI-4 | Review & KB health: publish pre-check, diff summary, staleness, feedback digest, coverage report, taxonomy hygiene | ✅ **Done.** C2 publish pre-check (`feat/assistant-publish-precheck`): pure `publishPreCheck(draft)` composes the hard publish gates (`publishChecks`) with B4 missing-section + B6 risky-command checks into one pass/fail verdict (unit-tested); the required gates alone still gate Publish, B4/B6 surface as non-blocking advisories with reasons (important first) in the Publish dialog. No backend/route change. C1 version diff summary (`feat/assistant-diff-summary`): backend `review.py` (`KBReviewer`/`OpenAICompatibleReviewer`/`FakeReviewer`/`get_reviewer`, `ASSISTANT_*` chat model, `_WrittenDiff` validate + one repair → `DiffSummary`, grounded strictly in the supplied section diffs, pytest), `POST /assistant/diff-summary` (reviewer+ / service, 502/503), BFF `POST /api/assistant/diff-summary` (reviewer gate + rate limit + assertion; computes the section diff server-side from the two stored snapshots via `compareSections`, so the client sends only slug + two versions), on-demand `DiffSummaryCard` on the version-compare view (plain-English recap + bullet highlights, informational only). OpenAPI regenerated. C3 staleness triage — deterministic core (`feat/assistant-staleness-triage`): pure `staleness.ts` (`stalenessInfo` flags published articles 12+ months since update; `outdatedReferences` scans title+summary+body for dated terms — Windows 10/7, IE, Azure AD→Entra ID, Server 2012/2008 EOL, Skype for Business, Basic auth, TLS 1.0/1.1 — each with a reviewer suggestion; unit-tested), `getStaleArticles` query (published, oldest-first, flattens current-version blocks via `blockProseText`), `StalenessTriage` panel on the reviewer Analytics page (read-only). No backend/route change. The LLM "propose an update draft" half of C3 is a later slice (reuses the drafter). C5 coverage report — deterministic core (`feat/assistant-coverage-report`): pure `coverage.ts` (`coverageStats` totals open-gap demand and counts gaps active in the last 30 days; unit-tested), `getCoverageGaps` query (open `KnowledgeGap` rows ranked by askCount then recency), `CoverageReport` panel on the reviewer Analytics page (headline stats + ranked list of unanswered questions with ask counts, read-only). No backend/route change. LLM theme-clustering shipped later in C5 (`feat/assistant-gap-clustering`, see AI-4 C5 below). C6 taxonomy hygiene — deterministic core (`feat/assistant-taxonomy-hygiene`): pure `taxonomy.ts` (`tagMergeSuggestions` union-finds tags that are the same term written differently — "Windows 11"/"windows-11"/"Windows11" — or one typo apart, with a digit-aware guard so version tags like Windows 10/11 never merge; canonical = most-used; unit-tested), `getTagUsage` query (all tags + article counts), `TaxonomyHygiene` panel on a new admin `/admin/taxonomy` page (+ sidebar nav), read-only merge suggestions. No backend/route change. C6 miscategorized detection (`feat/assistant-miscategorized`): extends `review.py` with `KBReviewer.find_miscategorized()` + `ArticleForReview`/`CategoryOption`/`MiscategorizedRequest`/`MiscategorizedFlag`/`MiscategorizedResult` + `_WrittenMiscat` (flags published articles whose content fits a different existing category better, suggested slug validated against the supplied set and required to differ from the current one, one flag per article, confidence normalized to low/medium/high, precision over recall; short-circuits without ≥1 article and ≥2 categories; reuses the generic `_repair`; pytest), `POST /assistant/miscategorized` (admin/service, 502/503), BFF `POST /api/assistant/miscategorized` (admin gate + rate limit + assertion; `getMiscategorizedInput` assembles published categorized articles + category list server-side, client sends nothing; enriches flags with article/category names, ranks by confidence), on-demand `MiscategorizedReview` panel on `/admin/taxonomy` (current→suggested category, confidence chip, reason; read-only). OpenAPI regenerated. Completes AI-4. C4 feedback digest (`feat/assistant-feedback-digest`): extends `review.py` with `KBReviewer.digest_feedback()` + `FeedbackDigestRequest`/`FeedbackDigest`/`_WrittenDigest` (clusters an article's not-helpful comments into themes + concrete suggested edits, grounded only in the comments, short-circuits empty; `_repair` now generic so both review capabilities share it; pytest), `POST /assistant/feedback-digest` (reviewer+/service, 502/503), BFF `POST /api/assistant/feedback-digest` (reviewer gate + rate limit + assertion; collects the article's not-helpful comments server-side, client sends only articleId), on-demand `FeedbackDigestCard` in the reviewer "Feedback notes" section of the article view (themes + suggested edits, informational only). OpenAPI regenerated. C3 update-draft (`feat/assistant-update-draft`): extends `drafter.py` with `KBDrafter.update()` + `UpdateRequest` + `_UPDATE_RULES` (refreshes a stale article to current practice, keeps still-correct facts/commands, updates flagged dated references else marks `TODO: verify`, reuses `to_parsed_draft`; pytest), `POST /assistant/update-draft` (author+/service, reuses `DraftResult`, 502/503), BFF `POST /api/assistant/update-draft` (author gate + rate limit + assertion; derives the dated-reference flags server-side via the pure `outdatedReferences(content)`, client sends only the draft text), editor **Update** button + `UpdateReviewDialog` (accept-only preview, Apply merges via `applyGeneratedDraft` keeping taxonomy; model never writes the DB). The route now returns the `outdatedReferences` matches alongside the draft, and the dialog lists them in an "Addressed N dated references" confirmation panel at the top so the author sees what the refresh targeted before applying. Closes the staleness triage→fix loop. OpenAPI regenerated. C5 theme-clustering (`feat/assistant-gap-clustering`): extends `review.py` with `KBReviewer.cluster_gaps()` + `GapItem`/`GapClusteringRequest`/`GapCluster`/`GapClustering` + `_WrittenClustering` (groups the open gap questions into labelled themes by id, each gap in at most one cluster, ids validated against the supplied set; short-circuits under 2 gaps; reuses the generic `_repair`; the model only groups, never does the demand math; pytest), `POST /assistant/cluster-gaps` (reviewer+/service, 502/503), BFF `POST /api/assistant/cluster-gaps` (analytics gate + rate limit + assertion; collects the open gaps server-side via `getCoverageGaps`, client sends nothing), pure `buildGapClusters(gaps, rawClusters)` in `coverage.ts` (sums demand deterministically with assign-first dedup, ranks by demand, top 10; unit-tested), on-demand `GapClusters` card in the Coverage panel (reviewer Analytics). OpenAPI regenerated. Remaining (LLM follow-up): C6 miscategorized detection. |
| AI-5 | Hybrid FTS + pgvector retrieval, conversation memory | ✅ **Done.** Hybrid retrieval shipped in AI-1. Slice 1 — deterministic rerank (`feat/assistant-rerank`, merged): pure `rerank.ts` (`rerankChunks` reorders the RRF-fused, access-gated candidates by fused score × a modest signal boost — exact-token presence (A4), question-term coverage, article/section title match — before the top-k cap; stable sort so a chunk is never demoted below an equal-signal one with a lower fused rank; fused `score` left intact for grounding/telemetry; `contentWords`/`rerankBoost`/`RERANK_WEIGHTS` unit-tested), wired into `retrieveChunks` (overfetch now uniform so the reranker has headroom; grounding keys off the top **fused** score, independent of rerank order). No API/schema change; weights tunable on the golden set alongside `GROUNDED_MIN_SCORE`. Slice 2 — LLM cross-encoder rerank (`feat/assistant-cross-encoder`): backend `reranker.py` (`KBReranker`/`OpenAICompatibleReranker`/`FakeReranker`/`get_reranker`, listwise one-shot that scores each snippet 0.0–1.0 for how well it alone answers the question, `_WrittenRerank` validate + one generic `_repair`, unknown ids dropped and scores clamped to [0, 1], `ASSISTANT_RERANK_ENABLED`/`ASSISTANT_RERANK_MODEL` settings default off so this is additive and not always-on; pytest), `POST /assistant/rerank` (reader+/service, 502/503, span `assistant.rerank`), BFF `cross-encoder.ts` (`rerankViaLLM` posts to the new route with a 60s user assertion — same pattern as `embed-client.ts` — and `CrossEncoderError` on any failure so the caller falls back; pure `applyLlmScores` reorders by `(llmScore, fusedScore, incomingIndex)` desc with unscored chunks pinned to the bottom in fused order; unit-tested), slotted into `retrieveChunks` behind `ASSISTANT_LLM_RERANK=1` — on success the LLM ordering overrides the deterministic rerank, on any failure (flag off / <2 candidates / service down / malformed scores) we fall through to the deterministic rerank, so the fused order is always a safe floor. Fused `score` left untouched (grounding still keys off the top **fused** score). OpenAPI regenerated. Slice 3 — golden-set evaluator (`feat/assistant-retrieval-eval`): `frontend/scripts/retrieval-eval/run.ts` + `fixtures.json` (20 seed-grounded question→expected-slug fixtures; mix of keyword-close, paraphrased, and symptom-shaped queries), `pnpm eval:retrieval` runs each fixture through `retrieveChunks` under three configs — `none` (fused only, baseline), `det` (deterministic rerank), `llm` (cross-encoder, strict: fails loudly instead of falling back) — and reports **Precision@k**, **MRR**, and **grounded-rate** per config, with a per-run JSON dump under `scripts/retrieval-eval/reports/` (gitignored). `retrieveChunks` gained an opt-in `rerank: "none" | "det" | "llm"` to override the production flag-driven path so the eval can label each run honestly; the production default (undefined) is unchanged. First run pending on a seeded dev DB to lock in the AI-1→AI-5 precision lift. Hardening (`fix/retrieval-eval-hardening`): pre-flight `/healthz` probe refuses to run when the backend is down (a dead-backend run used to silently produce keyword-only numbers that looked like bad retrieval), strict `"llm"` mode also throws when `embedQuestion` falls back (no more keyword-only runs mislabeled as LLM), eval defaults to admin so retrieval quality is measured independently from per-page visibility, `--as reader` to test visibility deliberately. First real baseline (20-fixture admin set, 2026-11-16): `none` MRR **1.000** p@5 0.200 grounded 1.000, `det` MRR 1.000 (no-op on a ceiling), `llm` MRR 0.974 (one timeout + q001 regression to rank 2) — fusion alone already hits every fixture at rank 1, so the AI-5 AC ("≥ 5 points over AI-1") was unreachable on this set. Harder fixtures (`feat/assistant-retrieval-eval-harder-fixtures`): added h001–h010 — confusable near-duplicate pairs (two local-admin-password articles, SN-integration vs Jira-SN-bridge, SSH-rotation vs break-glass-sudo) and symptom-first queries that avoid target-article title tokens (BitLocker without "BitLocker", VPN without "VPN", GPO without "GPO", print queue without "print server"). Plus `scripts/retrieval-eval/list-articles.ts` helper for future corpus inventory (`pnpm tsx scripts/retrieval-eval/list-articles.ts`). 30-fixture baseline (2026-11-17): `none` MRR **0.889**, `det` 0.872 (**-1.7 pts**), `llm` 0.897 (**+0.8 pts**, q013 timeout persists). AC ("≥ 5 pts over AI-1") not met on this corpus — LLM rerank gives real but small lift; deterministic rerank is a net negative on symptom-first queries. Recommendation supported by the data: keep `ASSISTANT_LLM_RERANK` default off; deterministic rerank wiring stays as a safe-floor fallback but shouldn't be the always-on default. D2 — conversation memory (`feat/assistant-conversation-retention`): the data layer (`AssistantConversation`/`AssistantMessage` with soft-delete), API routes (list/get/soft-delete + feedback), `ask.ts` history loading + `streamAnswer` consumption, and the `/assistant` History dialog were all already live. This slice enforces the Q2 decision (2026-11-17: 30 days, admin-configurable): adds `SiteSetting.conversationRetentionDays` (range 1–365, default 30) + `parseConversationRetentionDays` (unit-tested), pure `selectExpiredConversationIds` + `purgeExpiredConversations` (hard-deletes stale rows and soft-deleted rows; `AssistantMessage` cascades), `/api/cron/purge-conversations` (same bearer-token auth as `/api/cron/purge-versions`, registered in `vercel.json` at 05:15 daily), admin control + "Run retention now" action on `/admin/settings`. Closes AI-5. |

Decided 2026-11-02: Q1 readers get A1–A7; Q3 assistant uses its own `ASSISTANT_*` settings, ingestion `AI_*` untouched; Q5 hybrid retrieval in AI-1 (ADR 0004). Decided 2026-11-17: Q2 **30 days, admin-configurable (1–365)** — unblocks D2.

---

## 8. Quality (M7)

- ✅ A11y axe: Playwright + `@axe-core/playwright` clean on login, home, `/kb`, article, editor, integrations (2026-10-29). Auth once via `e2e/auth.setup.ts`. Commands: `pnpm test:a11y` / `pnpm test:a11y:install` / `pnpm test:a11y:report` (see `frontend/README.md`, `Docs/specs/13-a11y-keyboard.md`). On `chore/a11y-axe`.
- ✅ A11y keyboard: walkthrough passed 2026-11-02 (Cursor Chromium, Joe Clark). Skip link + `#main-content`; Add-integration dialog autofocuses Display name. On `chore/a11y-keyboard`.
- ✅ Lighthouse: public article gate Perf 90 / A11y 100 / BP 100 (2026-10-29). On `chore/lighthouse`.
- ⬜ Lighthouse signed-in TBT: shell still ~80 Perf; follow-up if we raise that bar.
- ✅ Visual regression: Playwright `visual` project — public + signed-in article baselines pass (2026-10-29). `pnpm test:visual` / `pnpm test:visual:update` (`Docs/specs/15-visual-regression.md`).
- ✅ Load test: article SSR health ~43 rps / p99 423ms; 100 concurrent ingest PASS (2026-10-30). `pnpm test:load:article` / `uv run python scripts/load_ingest.py` (`Docs/specs/16-load.md`). Webpack production needs `@tailwindcss/postcss`; ingest uses `asyncio.to_thread` so assertions clear under concurrency.
- ✅ Public article cache: `pnpm test:load:article` through nginx on `:80` hits 1092 rps / 0 err / p99 88 ms against a public published article (2026-12-28). `'use cache'` tagged `article:<id>`, mutation actions call `revalidateTag`, `proxy.ts` emits `Cache-Control: public, s-maxage=60`, `TechBase-Nginx` caches `/kb/` and bypasses on session cookie. Spec `Docs/specs/25-public-article-cache.md`; nginx setup `infra/nginx/README.md`.
- ✅ Security review: ASVS L1 checklist (`Docs/specs/17-security-asvs-l1.md`) checked 2026-10-30. Origin gate on mutating upload/view APIs; `.env.example`; CI `security-audit` (`pnpm audit --prod` + `pip-audit`); `deepmerge-ts@8.0.2` override; removed runtime `shadcn` CLI dep.
- ✅ Observability local: Tempo + Grafana for ingest traces (`infra/otel/`, `Docs/specs/19-observability.md`). On `chore/otel-dashboards`. Prometheus metrics remain open.

---

## 9. Decisions log

| Date       | Decision                                     | Rationale                                     |
|------------|----------------------------------------------|-----------------------------------------------|
| 2026-10-12 | Next.js 15 App Router + RSC                  | Streaming, server-first, matches team skillset |
| 2026-10-12 | Python FastAPI for ingestion                 | Mature doc-parsing ecosystem (`python-docx`, `pdfplumber`, `unstructured`) |
| 2026-10-12 | Redis for cache, sessions, queue (BullMQ)    | One operational dependency for three jobs      |
| 2026-10-12 | Postgres (Prisma) as primary store           | Relational model fits versioned articles       |
| 2026-10-12 | Pydantic as source-of-truth schema           | Generate TS types to prevent drift             |
| 2026-10-12 | Next 16 + React 19 + Tailwind v4 + Turbopack | Matches installed scaffold; `cacheComponents` + `partialPrefetching` on |
| 2026-10-12 | `lucide-react@1.x` for icons                 | Design-system standard; `Home` is now `House`  |
| 2026-10-12 | shadcn primitives installed by user, restyled by agent (claude.md §0.3) | Avoid hand-authored drift from shadcn source   |
| 2026-10-12 | Shell commands run by user, PowerShell syntax (claude.md §0.1) | Windows dev environment, agent proposes only   |
| 2026-10-12 | Next.js 16 Suspense wrappers for `usePathname()` and `await params` | Required for instant navigation; client hooks and URL data must be inside `<Suspense>` |
| 2026-10-12 | Layouts use explicit `{ children: React.ReactNode }` instead of generated `LayoutProps` | `LayoutProps` only exists while `next dev` runs; explicit type lets `tsc` work standalone |
| 2026-10-13 | Pin Prisma to v6 (`prisma@6`, `@prisma/client@6`) | Prisma 8 RC replaced `migrate` with a platform CLI; v6 keeps `migrate dev` + `db seed` |
| 2026-10-13 | DB reads sit inside `<Suspense>`; no `dynamic` / `generateStaticParams` | `cacheComponents` rejects those route configs; Suspense is the dynamic hole |
| 2026-10-13 | shadcn `dialog` + `button` (Base UI). Init must not own `--accent` | shadcn's accent is a hover wash; TechBase accent stays cobalt `#1E6BFF` |
| 2026-10-14 | Opaque server sessions in Postgres, not a browser JWT or Auth.js | Logout and role change must revoke access. FastAPI checks a 60s HMAC assertion and does not open the auth tables. [ADR 0001](Docs/specs/adr/0001-server-managed-sessions.md) |
| 2026-10-14 | Login required, with a per-article public flag | Published + `visibility=public` is the only anonymous read. The rest of the app stays behind the session |
| 2026-10-29 | Locked stack recorded as ADR 0003 | Next 16, FastAPI, Prisma 6, Tailwind/shadcn, uv/pnpm, OpenAPI→TS; alternatives need a new ADR. [ADR 0003](Docs/specs/adr/0003-stack-choices.md) |
| 2026-10-30 | Prod LLM = current OpenAI-compatible stack | Same `AI_*` / OpenRouter path as local; interface stays pluggable. |
| 2026-10-30 | Single-tenant | No tenant id in schema; multi-tenant deferred. |
| 2026-10-30 | Auth = password + optional MFA/passkeys | Entra/OIDC deferred. |
| 2026-11-02 | pgvector + section chunks for AI Assistant retrieval, hybrid with FTS from AI-1 | Covers paraphrased questions as well as exact error codes; one datastore keeps permission filtering in one SQL statement. [ADR 0004](Docs/specs/adr/0004-pgvector-hybrid-retrieval.md) |

---

## 10. Open questions

- ✅ Single-tenant (2026-10-30). Multi-tenant deferred.
- ✅ Primary prod LLM = current OpenAI-compatible (`AI_*`) stack (2026-10-30).
- ✅ SSO not required — current auth methods (2026-10-30).
- ⬜ PDF OCR for scanned docs — deferred.

---

## 11. Risks

- **LLM extraction quality on messy PDFs.** Mitigation: unstructured fallback, human-in-the-loop draft, strict Pydantic validation.
- **Scope creep into "general wiki".** Mitigation: ruthlessly keep IT-pro framing; reject features that aren't about ingesting or finding IT runbooks.
- **Design drift toward generic SaaS.** Mitigation: enforce `02-design-system.md`; review each new screen against the mock.
