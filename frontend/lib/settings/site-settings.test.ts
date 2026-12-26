import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  accentTokens,
  contrastRatio,
  parseAccent,
  parseConversationRetentionDays,
  parseEmailDomains,
  parseLogoUrl,
  parseRetentionDays,
} from "./site-settings";

describe("site settings", () => {
  it("accepts a 6-digit accent and rejects anything else", () => {
    assert.equal(parseAccent("#1e6bff"), "#1E6BFF");
    assert.equal(parseAccent("1E6BFF"), null);
    assert.equal(parseAccent("#fff"), null);
  });

  it("lightens the accent until it reads as text in dark mode", () => {
    for (const hex of ["#1A5AE0", "#7F1D1D", "#000000"]) {
      assert.ok(contrastRatio(accentTokens(hex).onDark, "#111A2E") >= 4.5, hex);
    }
    assert.equal(accentTokens("#FFFFFF").onDark, "#FFFFFF");
  });

  it("keeps version retention between 30 and 3650 days", () => {
    assert.equal(parseRetentionDays("365"), 365);
    assert.equal(parseRetentionDays("29"), null);
    assert.equal(parseRetentionDays("3651"), null);
  });

  it("keeps conversation retention between 1 and 365 days", () => {
    assert.equal(parseConversationRetentionDays("30"), 30);
    assert.equal(parseConversationRetentionDays("1"), 1);
    assert.equal(parseConversationRetentionDays("365"), 365);
    assert.equal(parseConversationRetentionDays("0"), null);
    assert.equal(parseConversationRetentionDays("366"), null);
    assert.equal(parseConversationRetentionDays("-5"), null);
    assert.equal(parseConversationRetentionDays("thirty"), null);
  });

  it("accepts an http logo URL and a blank field", () => {
    assert.deepEqual(parseLogoUrl(""), { ok: true, logoUrl: null });
    assert.deepEqual(parseLogoUrl("https://cdn.example.com/logo.png"), {
      ok: true,
      logoUrl: "https://cdn.example.com/logo.png",
    });
    assert.deepEqual(parseLogoUrl("javascript:alert(1)"), { ok: false });
  });

  it("normalizes allowed email domains and rejects a bare name", () => {
    const parsed = parseEmailDomains("Contoso.com, fabrikam.com\ncontoso.com");
    assert.deepEqual(parsed, { ok: true, domains: ["contoso.com", "fabrikam.com"] });
    assert.deepEqual(parseEmailDomains("not a domain"), { ok: false });
  });
});
