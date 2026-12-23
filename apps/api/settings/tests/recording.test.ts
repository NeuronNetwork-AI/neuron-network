import assert from "node:assert/strict";
import { test } from "node:test";
import { readSettings } from "../index.ts";

test("a recording with an empty name is no recording, and the server listens where it was told", () => {
  const { story, web } = readSettings({ argv: ["--record", ""], env: { PORT: "8080" } });

  assert.deepEqual([story.record, web.port], [null, 8080]);
});
