import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { inngestVideoPipelineEnabled } from "./video-trigger";

describe("inngestVideoPipelineEnabled", () => {
  const original = process.env.INNGEST_VIDEO_PIPELINE;

  afterEach(() => {
    if (original === undefined) delete process.env.INNGEST_VIDEO_PIPELINE;
    else process.env.INNGEST_VIDEO_PIPELINE = original;
  });

  for (const on of ["1", "true", "on", "TRUE", "On"]) {
    it(`treats ${JSON.stringify(on)} as enabled`, () => {
      process.env.INNGEST_VIDEO_PIPELINE = on;
      assert.equal(inngestVideoPipelineEnabled(), true);
    });
  }

  for (const off of ["", "0", "false", "no", undefined]) {
    it(`treats ${JSON.stringify(off)} as disabled`, () => {
      if (off === undefined) delete process.env.INNGEST_VIDEO_PIPELINE;
      else process.env.INNGEST_VIDEO_PIPELINE = off;
      assert.equal(inngestVideoPipelineEnabled(), false);
    });
  }
});
