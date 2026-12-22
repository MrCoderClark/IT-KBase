import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compact, formatDuration } from "./video-stats-card";
import { buildDownloadName } from "./video-download-button";

describe("compact", () => {
  it("returns the integer string under 1000", () => {
    assert.equal(compact(0), "0");
    assert.equal(compact(42), "42");
    assert.equal(compact(999), "999");
  });

  it("renders one decimal in the low-thousands range", () => {
    assert.equal(compact(1204), "1.2k");
    assert.equal(compact(9999), "10.0k");
  });

  it("drops the decimal past 10k", () => {
    assert.equal(compact(18_400), "18k");
    assert.equal(compact(999_999), "1000k");
  });

  it("switches to millions above 1_000_000", () => {
    assert.equal(compact(1_200_000), "1.2M");
  });

  it("returns 0 for non-finite or negative", () => {
    assert.equal(compact(Number.NaN), "0");
    assert.equal(compact(-5), "0");
  });
});

describe("formatDuration", () => {
  it("shows M:SS under an hour", () => {
    assert.equal(formatDuration(0), "0:00");
    assert.equal(formatDuration(7), "0:07");
    assert.equal(formatDuration(65), "1:05");
    assert.equal(formatDuration(1125), "18:45");
  });

  it("switches to H:MM:SS at the hour mark", () => {
    assert.equal(formatDuration(3600), "1:00:00");
    assert.equal(formatDuration(3661), "1:01:01");
  });

  it("clamps garbage input", () => {
    assert.equal(formatDuration(Number.NaN), "0:00");
    assert.equal(formatDuration(-10), "0:00");
  });
});

describe("buildDownloadName", () => {
  it("replaces the extension with .mp4", () => {
    assert.equal(buildDownloadName("VPN Setup.mov"), "VPN_Setup.mp4");
    assert.equal(buildDownloadName("recording.mkv"), "recording.mp4");
  });

  it("sanitises characters that would confuse a filesystem", () => {
    assert.equal(buildDownloadName("Q4: Review / final.mp4"), "Q4_Review_final.mp4");
  });

  it("falls back to 'video.mp4' when the stem is empty", () => {
    assert.equal(buildDownloadName(".mp4"), "video.mp4");
    assert.equal(buildDownloadName(""), "video.mp4");
  });

  it("caps very long names", () => {
    const long = "a".repeat(200) + ".mov";
    const out = buildDownloadName(long);
    assert.ok(out.endsWith(".mp4"));
    assert.ok(out.length <= 84); // 80-char stem + ".mp4"
  });
});
