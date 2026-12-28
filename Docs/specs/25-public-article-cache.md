# 25 — Public article cache

> Lifts `pnpm test:load:article` on a public article from ~43 rps to ≥1000
> rps without changing rendered HTML or view-count semantics. Closes the
> M7 "article 1k rps" line in `08-roadmap.md` / `16-load.md`.

## 1. Goal

A public article (`Article.visibility = "public"`, `status = "published"`)
renders the same HTML for every anonymous visitor. Today the route
re-queries Postgres and re-renders React on every hit; a laptop maxes
out at ~43 rps with p99 climbing. The target is ≥1000 rps on the local
load gate (`LOAD_ARTICLE_MIN_RPS=1000`), served from a shared cache.

Non-goal: raising signed-in `/kb/[slug]` throughput. That path is
per-user (role, per-page permission, draft state) and stays uncached.

## 2. Today's state

- `frontend/proxy.ts` rewrites `/kb/[slug]` → `/p/[slug]` when there is
  no session.
- `frontend/app/p/[slug]/page.tsx`:
  1. `await params` → `slug`
  2. `getArticleBySlug(slug)` — article + current version + blocks + author + category + tags
  3. `effectiveArticleAccess(article.id)` — permission eval
  4. `canOpenPublicArticle(article, effective.mode)` → `notFound()` / `redirect("/login?next=…")`
  5. `<PublicArticle article={…} />`
- No `Cache-Control` set on the response.
- Anonymous view counting lives inside `<PublicArticle>` as a tiny
  client beacon (one write per browser cookie per UTC day).

Bottlenecks visible under `pnpm test:load:article`:
- Postgres joins on every request (article + version + blocks).
- `effectiveArticleAccess` runs a permission query even though a
  `public` published article never needs one.
- React SSR cost on a long article dominates CPU once the DB is warm.

## 3. Target

### 3.1 Short-circuit the permission query

In `/p/[slug]`, if `article.visibility === "public"` and
`article.status === "published"`, skip `effectiveArticleAccess` and go
straight to render. Per-page permissions on a `public` article are not
meaningful — the slug is already world-readable.

### 3.2 `'use cache'` on the cacheable body

Factor the route into:

- **Shell** (uncached): `await params`, `notFound` check, response
  headers.
- **Body**: a new async Server Component `PublicArticleBody({ slug })`
  marked with `'use cache'`, keyed on `[slug]`, that does the DB fetch
  and renders `<PublicArticle>`. Tag the cache entry with
  `article:${article.id}`.

Next 16 `'use cache'` (Cache Components) handles in-process reuse; tag
revalidation purges all cached slugs for a given article id regardless
of slug changes.

### 3.3 `Cache-Control` headers on the response

When the body resolves to a public published article, set:

```
Cache-Control: public, s-maxage=60, stale-while-revalidate=600
```

on the `/p/[slug]` response (`headers()` from `next/headers` in Server
Component, or a `Response` wrapper). A CDN in front — Cloudflare,
Fastly, Vercel edge — will serve the cached HTML without touching
Next.js for 60s and will revalidate in the background for the next
600s. The local load gate hits the Node cache (no CDN), still closing
the gap via `'use cache'`.

404 and redirect responses stay `Cache-Control: private, no-store` so
an unpublish takes effect immediately for future readers.

### 3.4 Invalidation

Every server action that can change what a public article renders
calls:

```ts
import { revalidateTag } from "next/cache";
revalidateTag(`article:${articleId}`);
```

Hooks to wire (file : action):

- `frontend/lib/articles/publish.ts` : publish, unpublish
- `frontend/lib/articles/actions.ts` : save (current version blocks changed), visibility flip, delete, restore
- `frontend/lib/articles/versions.ts` : restore older version as new current
- `frontend/lib/articles/notes.ts` : note add / delete (only if notes render in the public view — if not, skip)

Each of these already runs on the server; the revalidate call is one
line next to the Prisma write.

### 3.5 Anonymous view counter

Keep the beacon as-is. It already runs after the HTML paints, so it is
unaffected by HTML caching. The beacon writes to an API route
(`/api/kb/[slug]/anon-view`) that stays uncached. Daily-unique
semantics are preserved because the cookie is per-browser, not
per-render.

## 4. Edge cases

- **Publish → immediately unpublish**: `revalidateTag` fires on both,
  but a CDN might still serve the public HTML up to `s-maxage` (60s)
  if the second revalidate landed before the first propagated. Local
  Node cache honors the tag synchronously, so the local gate is tight.
  In prod, worst case is 60s of stale public HTML on an article that
  was public for a moment — acceptable; an operator who needs instant
  removal sets visibility to `private` and purges the CDN cache tag
  through its own API.
- **Visibility flip public → private (no unpublish)**: same 60s window.
  `canOpenPublicArticle` in the shell still redirects to `/login` on
  the next uncached render.
- **Article soft-delete**: `revalidateTag` + the shell's `notFound()`
  cover it.
- **Slug change**: tag is keyed by `article.id`, so the old slug's
  cache entry is purged too. The old slug returns 404 after redirect
  rules fire.
- **Signed-in reader on `/kb/[slug]`**: proxy does not rewrite, they
  hit the signed-in route. Untouched by this spec.
- **Public article with per-page permission rows in the DB**: ignored.
  `public` + `published` is the gate (§3.1).

## 5. Open questions

1. Is a 60s stale window after an unpublish acceptable in prod, or do
   we need `s-maxage=0, stale-while-revalidate=0` and rely only on the
   in-process `'use cache'`? **Default: 60s** — article content is
   low-risk and the throughput win comes from the CDN layer.
2. Which CDN sits in front in prod? This spec sets headers only; the
   provisioning (Cloudflare page rule, Vercel cache config, Fastly VCL)
   is out of scope. Document the expected headers in the runbook and
   let ops wire the edge separately.
3. Should the anonymous view counter move server-side to a Redis `HLL`
   under this cached path, or stay as the current browser beacon?
   **Default: keep the beacon.** HLL is a separate throughput story
   and is already noted as "later" in §7 of progress.md.

Answered inline; the three defaults ship unless pushed back on during
review.

## 6. Acceptance

The 1k rps gate is a shared-cache measurement, so it has to be taken
from in front of a shared cache. On this Windows box the shared cache
is nginx running as `TechBase-Nginx` on `:80`, proxying to
`TechBase-Web` on `:3000` (`infra/nginx/` — see its README). The load
gate runs against `:80`; direct `:3000` stays live for development and
bypasses the cache.

- `pnpm test:load:article` against `http://127.0.0.1` with
  `LOAD_ARTICLE_PATH=/kb/<public-published-slug>` and
  `LOAD_ARTICLE_MIN_RPS=1000` passes: **≥1000 rps, 0 errors, p99
  ≤100 ms** (one measured run: 1092 rps, p50 44 ms, p95 53 ms,
  p99 88 ms).
- `curl -D - http://127.0.0.1/kb/<slug>` twice in a row shows
  `X-Cache-Status: MISS` on the first hit and `HIT` on the second.
- `pnpm test:load:article` against `http://127.0.0.1:3000` (no nginx,
  direct Node) with default thresholds (15 rps floor) still passes —
  the cached path must not regress below the uncached floor.
- Manual: publish an article, hit it, unpublish, hit it again within
  1s → second response is `notFound` or `/login` redirect, not the
  stale public HTML. In-process cache is tag-invalidated synchronously;
  nginx's 60 s TTL is the only remaining stale window, and the next
  revalidation picks up the change.
- Manual: edit a public article's title, save, hit it → new title
  appears without a server restart.
- No HTML diff between cached and uncached renders on the same article.
- `pnpm exec tsc --noEmit`, `pnpm build`, `pnpm test` all green.

**Prod CDN.** The same `Cache-Control: public, s-maxage=60,
stale-while-revalidate=600` header lets a CDN sit in front of the
Windows box (Cloudflare, Fastly, …) without any further app change.
CDN provisioning is out of scope for this spec (§7).

## 7. Out of scope

- Signed-in `/kb/[slug]` — per-user, stays uncached.
- CDN provisioning in prod (Cloudflare / Vercel / Fastly rules).
- Prometheus golden-signal metrics on the cache (hit rate, age) — a
  separate M7 track.
- Redis-backed anonymous-view HLL.
- ISR via `generateStaticParams` on every public article — the slug
  set changes constantly as articles are published / unpublished, and
  `'use cache'` + tag revalidation covers the same ground without the
  prerender cost at build.
