# TechBase front door — nginx

A tiny nginx install running as the Windows service **`TechBase-Nginx`**
on `:80`. It sits in front of Next.js (`TechBase-Web`, `:3000`) and
caches anonymous `/kb/[slug]` responses so a public article serves at
≥1000 rps without touching Node. See `Docs/specs/25-public-article-cache.md`.

The whole nginx binary tree lives here (`nginx.exe`, `cache/`, `logs/`,
etc.) but only `conf/nginx.conf`, this README, and `.gitignore` are
checked in. Everything else is per-host state.

## Layout

```
infra/nginx/
  nginx.exe        (vendored binary — not in git)
  conf/
    nginx.conf     ← the config we ship
    mime.types     (ships with nginx)
    ...
  cache/           (proxy_cache_path — not in git)
  logs/            (access + error logs — not in git)
  temp/            (nginx internals — not in git)
  html/            (default pages, unused — not in git)
```

## Install (one-time)

1. Download the Windows build from <https://nginx.org/en/download.html>
   (stable), unzip it, and move the contents into `infra/nginx/`.
2. Overwrite `conf/nginx.conf` with the repo copy if the installer
   replaced it — the repo version is the one that works.
3. Install `nssm` (<https://nssm.cc/download>) if it isn't already on
   `PATH`.
4. Register the service (admin PowerShell):

   ```powershell
   nssm install TechBase-Nginx "D:\Code\aw\it-kbase\infra\nginx\nginx.exe" "-p" "D:\Code\aw\it-kbase\infra\nginx"
   nssm set     TechBase-Nginx AppStdout "D:\Code\aw\it-kbase\infra\nginx\logs\service.out.log"
   nssm set     TechBase-Nginx AppStderr "D:\Code\aw\it-kbase\infra\nginx\logs\service.err.log"
   Start-Service TechBase-Nginx
   ```

   `-p <prefix>` makes every relative path in `nginx.conf` resolve
   under this directory, so the cache and logs stay inside the repo
   folder.

## Operate

```powershell
# Reload config without dropping connections
nginx.exe -p D:\Code\aw\it-kbase\infra\nginx -s reload

# Hard restart (picks up listener changes, flushes workers)
nssm restart TechBase-Nginx

# Status
nssm status TechBase-Nginx

# Tail the error log while debugging
Get-Content D:\Code\aw\it-kbase\infra\nginx\logs\error.log -Wait -Tail 50
```

## How it maps to the app

- `:80 /` → Next.js on `:3000`, pass-through, no cache.
- `:80 /kb/`:
  - Anonymous (no cookie) → cached. Next's `proxy.ts` rewrites
    `/kb/[slug]` to `/p/[slug]` internally and sets
    `Cache-Control: public, s-maxage=60, stale-while-revalidate=600`;
    nginx honors it.
  - Signed-in (session cookie present) → `proxy_cache_bypass` /
    `proxy_no_cache` on `$http_cookie` skip the cache entirely, so the
    per-user render is never shared.
  - Every response carries `X-Cache-Status: HIT|MISS|BYPASS|EXPIRED|…`
    to make hit rate easy to inspect with `curl -D -`.
- `:80 /api/jobs/` and `:80 /api/assistant/messages` →
  `proxy_buffering off; proxy_cache off; proxy_read_timeout 1h` so SSE
  streams aren't buffered or dropped.

Direct `:3000` keeps working for dev — it just skips nginx and the
cache. The load gate for spec 25 (`LOAD_ARTICLE_BASE_URL=http://127.0.0.1`)
has to hit `:80` to measure the shared cache.

## Invalidation

Article mutations call `revalidateTag(article:<id>, …)` in
`frontend/lib/actions/{save,delete,restore-article-version}.ts` to
purge Next's in-process `'use cache'` entry. nginx's own TTL
(`s-maxage=60`) is the only remaining stale window; it's short enough
that no out-of-band purge is wired in. If that changes, add an
`nginx -s reload` or a purge-module step to the mutation path.
