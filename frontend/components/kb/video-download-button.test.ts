import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildDownloadName } from "./video-download-button";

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
