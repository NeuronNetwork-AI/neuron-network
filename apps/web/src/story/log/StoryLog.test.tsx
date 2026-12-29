import { render } from "@testing-library/react";
import { describe, expect, test } from "vite-plus/test";
import type { LogEntry } from "../state/logEntries.ts";
import { Follower } from "./Follower.ts";
import { StoryLog } from "./StoryLog.tsx";

const follower = new Follower({
  now: () => 0,
  request: () => 0,
  cancel: () => {},
  prefersLessMotion: () => true,
});

describe("a long story", () => {
  test("does not redraw its old lines when a new one arrives", () => {
    let reads = 0;
    const old: LogEntry = {
      kind: "note",
      key: 0,
      style: "note",
      get text() {
        reads += 1;
        return "Old";
      },
    };
    const view = render(<StoryLog entries={[old]} follower={follower} />);
    const readsBefore = reads;

    const added: LogEntry = { kind: "note", key: 1, style: "note", text: "New" };
    view.rerender(<StoryLog entries={[old, added]} follower={follower} />);

    expect(view.container.textContent).toBe("OldNew");
    expect(reads).toBe(readsBefore);
  });
});
