import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  IDLE_AFTER_MS,
  INGEST_ACTIVE_STATUSES,
  STUCK_AFTER_MS,
  VIDEO_ACTIVE_STATUSES,
  computeRunningState,
  stuckStatus,
} from "@/lib/inngest/stuck";

describe("computeRunningState", () => {
  const now = new Date("2026-12-26T12:00:00Z");

  it("returns 'running' for a healthy mid-pipeline row", () => {
    const row = {
      startedAt: new Date(now.getTime() - 60_000), // started 1 minute ago
      updatedAt: new Date(now.getTime() - 15_000), // last touched 15 s ago
    };
    assert.equal(computeRunningState(row, now), "running");
  });

  it("flips to 'stuck' when idle beyond IDLE_AFTER_MS", () => {
    const row = {
      startedAt: new Date(now.getTime() - 2 * 60_000),
      updatedAt: new Date(now.getTime() - (IDLE_AFTER_MS + 1_000)),
    };
    assert.equal(computeRunningState(row, now), "stuck");
  });

  it("flips to 'stuck' when elapsed beyond STUCK_AFTER_MS", () => {
    const row = {
      startedAt: new Date(now.getTime() - (STUCK_AFTER_MS + 1_000)),
      updatedAt: new Date(now.getTime() - 10_000), // still writing progress
    };
    assert.equal(computeRunningState(row, now), "stuck");
  });

  it("treats a null startedAt as 'running' until idle timeout fires", () => {
    const row = {
      startedAt: null,
      updatedAt: new Date(now.getTime() - 2_000),
    };
    assert.equal(computeRunningState(row, now), "running");
  });
});

describe("stuckStatus", () => {
  const now = new Date("2026-12-26T12:00:00Z");

  it("returns null for a terminal ingest status", () => {
    for (const status of ["succeeded", "succeeded_with_warnings", "failed", "cancelled"]) {
      assert.equal(
        stuckStatus(
          { status, startedAt: new Date(now.getTime() - 60_000), updatedAt: now },
          INGEST_ACTIVE_STATUSES,
          now,
        ),
        null,
        `status=${status} should be null`,
      );
    }
  });

  it("returns null for a terminal video status", () => {
    for (const status of ["ready", "failed"]) {
      assert.equal(
        stuckStatus(
          { status, startedAt: new Date(now.getTime() - 60_000), updatedAt: now },
          VIDEO_ACTIVE_STATUSES,
          now,
        ),
        null,
        `status=${status} should be null`,
      );
    }
  });

  it("returns 'running' for an active ingest status with recent progress", () => {
    assert.equal(
      stuckStatus(
        {
          status: "extracting",
          startedAt: new Date(now.getTime() - 2 * 60_000),
          updatedAt: new Date(now.getTime() - 20_000),
        },
        INGEST_ACTIVE_STATUSES,
        now,
      ),
      "running",
    );
  });

  it("returns 'stuck' for an active ingest status that's gone silent", () => {
    assert.equal(
      stuckStatus(
        {
          status: "parsing",
          startedAt: new Date(now.getTime() - 10 * 60_000),
          updatedAt: new Date(now.getTime() - (IDLE_AFTER_MS + 1_000)),
        },
        INGEST_ACTIVE_STATUSES,
        now,
      ),
      "stuck",
    );
  });

  it("returns 'stuck' for a long-running video that overshot STUCK_AFTER_MS", () => {
    assert.equal(
      stuckStatus(
        {
          status: "processing",
          startedAt: new Date(now.getTime() - (STUCK_AFTER_MS + 1_000)),
          updatedAt: new Date(now.getTime() - 10_000),
        },
        VIDEO_ACTIVE_STATUSES,
        now,
      ),
      "stuck",
    );
  });
});
