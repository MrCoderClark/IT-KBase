import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { groupCues, parseVtt } from "./vtt";

const VTT = `WEBVTT

1
00:00:00.000 --> 00:00:04.500
Open the admin center.

01:02.250 --> 01:05.000
Search by email,
not by name.
`;

describe("video transcript", () => {
  it("parses cues with and without ids or hours", () => {
    assert.deepEqual(parseVtt(VTT), [
      { start: 0, end: 4.5, text: "Open the admin center." },
      { start: 62.25, end: 65, text: "Search by email, not by name." },
    ]);
  });

  it("puts each cue under the chapter it starts in", () => {
    const groups = groupCues(parseVtt(VTT), [
      { t: 60, title: "Find the user" },
      { t: 90, title: "Wrap up" },
    ]);
    assert.deepEqual(
      groups.map((group) => [group.chapter?.title ?? null, group.cues.length]),
      [[null, 1], ["Find the user", 1], ["Wrap up", 0]],
    );
  });

  it("needs no chapters", () => {
    assert.equal(groupCues(parseVtt(VTT), []).length, 1);
    assert.deepEqual(groupCues([], []), []);
  });
});
