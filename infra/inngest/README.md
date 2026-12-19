# Inngest — local dev server

This directory runs the Inngest binary in **dev mode** as a Docker service.
Phase 0 is scaffolding only — the smoke-test functions in both runtimes
(`frontend/lib/inngest/functions.ts` and `backend/src/backend/inngest_app/functions.py`)
exist to prove the plumbing end-to-end. Nothing real is routed through Inngest
yet; that's Phase 1 (video pipeline) and Phase 2 (ingest pipeline).

## Start / stop

```powershell
# from the repo root
docker compose -f infra/inngest/docker-compose.yml up -d
docker compose -f infra/inngest/docker-compose.yml logs -f
docker compose -f infra/inngest/docker-compose.yml down
```

- UI + event ingest: <http://localhost:8288>
- The dev server auto-discovers functions at:
  - `http://host.docker.internal:3000/api/inngest` (Next.js)
  - `http://host.docker.internal:8080/api/inngest` (FastAPI)

Both apps must be running for the dev server to find their functions. In the
Inngest UI's **Apps** tab you should see `techbase-web` and `techbase-backend`
listed, each with their smoke-test function.

## Smoke test

Send an event from the Inngest UI:

1. Open <http://localhost:8288>
2. Go to **Events** → **Send event**
3. Event name: `test/ping`
4. Payload: `{ "from": "manual" }`
5. Send.

Expected: two new runs appear under **Runs**, one from `techbase-web` and
one from `techbase-backend`, both completing successfully with a `pong`
return value.

## Why dev mode here

- No Postgres / Redis dependencies to manage for Phase 0.
- No signing keys to configure. SDKs connect to the dev server without auth.
- State is in-memory and lost on restart, which doesn't matter yet because
  nothing user-visible depends on Inngest in Phase 0.

Phase 1 upgrades this to the production-mode binary pointed at our existing
`aw_it_kbase` Postgres (new schema `inngest`) and Memurai (Redis) — same
image, different command + env.

## Troubleshooting

- **Inngest UI shows 0 apps.** Confirm `frontend` and `backend` are both
  running and each `/api/inngest` responds `200 OK`. From the host:
  ```powershell
  curl http://localhost:3000/api/inngest
  curl http://localhost:8080/api/inngest
  ```
- **Inngest UI shows apps but 0 functions.** The route handler is reachable
  but no functions were registered. Check `frontend/lib/inngest/functions.ts`
  and `backend/src/backend/inngest_app/functions.py` are both exporting the
  smoke-test function and that the route handler passes them to `serve()`.
- **Container keeps restarting.** `docker compose logs inngest` will show the
  reason — usually a port conflict on `:8288` (shut down whatever else is on
  that port) or a network issue reaching `host.docker.internal`.
