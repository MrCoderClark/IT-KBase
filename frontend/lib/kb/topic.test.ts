import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contrastRatio } from "../settings/site-settings";
import { TOPIC_COVER, topicFor } from "./topic";

describe("article topics", () => {
  it("uses the category before the title", () => {
    assert.equal(topicFor({ name: "Linux" }, "Join a Windows device"), "linux");
    assert.equal(topicFor({ name: "Active Directory" }), "identity");
    assert.equal(topicFor({ name: "Microsoft 365" }), "mail");
  });

  it("falls back to the title, then to general", () => {
    assert.equal(topicFor(null, "Unable to Run Sysprep"), "windows");
    assert.equal(topicFor({ name: "Facilities" }, "Reset the VPN client"), "network");
    assert.equal(topicFor(null, "Help"), "general");
  });

  it("keeps cover text at AA contrast", () => {
    for (const { bg, ink } of Object.values(TOPIC_COVER)) assert.ok(contrastRatio(bg, ink) >= 4.5, bg);
  });
});
