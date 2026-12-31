import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vite-plus/test";
import { isRecord } from "../../server/records.ts";
import { parseFeedEvent, parseFeedMessage } from "./parseEvent.ts";
import { parseRecording } from "./recording.ts";

const RECORDED = path.join(import.meta.dirname, "../../../../site/story/recorded.json");

describe("a message from the feed", () => {
  test.each([
    ["not text", 7],
    ["not JSON", "{"],
    ["not an object", "[1]"],
    ["without a type", "{}"],
    ["a turn without a number", '{"type":"turn","who":"lily"}'],
    ["a line without its blocks", '{"type":"end","n":1,"line":"Hi","tokens":2}'],
    ["a greeting without a model", '{"type":"hello","cast":[]}'],
  ])("is left out when it is %s", (_, data) => {
    expect(parseFeedMessage(data)).toBeNull();
  });

  test.each(["ask", "guest", "something new", "toString", "__proto__"])(
    "of the type %s changes nothing",
    (type) => {
      expect(parseFeedEvent({ type, n: 1 })).toEqual({ type: "other" });
    },
  );
});

describe("the recording the site ships", () => {
  test("is read with every one of its events", () => {
    const recorded: unknown = JSON.parse(readFileSync(RECORDED, "utf8"));
    const events = isRecord(recorded) ? recorded["events"] : null;

    const read = parseRecording(recorded)?.events;

    expect(read?.length).toBeGreaterThan(0);
    expect(read?.length).toBe(Array.isArray(events) ? events.length : 0);
  });

  test.each([null, {}, { events: [] }, { recorded: "soon", events: [] }])(
    "is refused when it reads %j",
    (value) => {
      expect(parseRecording(value)).toBeNull();
    },
  );
});
