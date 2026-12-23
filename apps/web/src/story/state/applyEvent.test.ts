import { describe, expect, test } from "vite-plus/test";
import { parseFeedEvent } from "../feed/parseEvent.ts";
import { end, hello, turn } from "../testing/events.ts";
import { applyEvent } from "./applyEvent.ts";
import type { LogEntry } from "./logEntries.ts";
import { emptiedStory, INITIAL_STORY } from "./storyState.ts";
import type { StoryState } from "./storyState.ts";

function after(...events: readonly object[]): StoryState {
  return events.reduce<StoryState>((state, value) => {
    const event = parseFeedEvent(value);
    return event ? applyEvent(state, event, { me: null, isNew: false }) : state;
  }, emptiedStory(INITIAL_STORY));
}

const bodyOf = (entry: LogEntry) => ("body" in entry ? entry.body : entry.text);

const lastOf = (state: StoryState) => {
  const entry = state.log?.at(-1);
  return entry ? bodyOf(entry) : null;
};

const text = (words: string) => ({ type: "text", n: 1, text: words });

describe("a line being written", () => {
  test("stops a speech at its closing quote", () => {
    expect(lastOf(after(hello(), turn(1), text('  Look up" she '), text("said")))).toBe("Look up");
  });

  test("stops the narrator at the first sentence", () => {
    const state = after(hello(), turn(1, { kind: "narration" }), text("It snowed. Then"));

    expect(lastOf(state)).toBe("It snowed.");
  });

  test("drops its words when it is written again", () => {
    const state = after(hello(), turn(1), text("Oh"), { type: "retry", n: 1 });

    expect(lastOf(state)).toBe("");
    expect(state.log?.at(-1)).toMatchObject({ work: { text: "Writing it again" } });
  });

  test.each([
    ["pass", "Nothing to add this turn."],
    ["skip", "This turn didn't finish. It's being written again."],
  ])("says what happened on %s", (type, words) => {
    const state = after(hello(), turn(1), { type, n: 1, who: "lily" });

    expect(lastOf(state)).toBe(words);
    expect(state.cast?.[0]).toMatchObject({ isSpeaking: false });
  });

  test("ignores words and endings for a turn it never saw", () => {
    const greeted = after(hello());

    const state = after(hello(), text("Oh"), end(1, "Hi"), { type: "retry", n: 1 });

    expect(state.log).toEqual(greeted.log);
    expect(state.statsLine).toBe("");
  });
});

describe("a finished line", () => {
  test("is quoted and counted", () => {
    const state = after(
      hello(),
      turn(1),
      end(1, "Hi"),
      turn(2),
      end(2, "Bye", { slots: [11, 12] }),
    );

    expect(lastOf(state)).toBe('"Bye"');
    expect(state.statsLine).toBe("2 lines · 10 word pieces chosen on chain · 3 blocks");
    expect(state.cast?.[0]).toMatchObject({ lines: 2, tokens: 10, isSpeaking: false });
  });
});

describe("news from the story", () => {
  test("tells what a character has come to like", () => {
    const cast = [{ id: "lily", persona: "Lily likes boats.", traits: ["boats"] }];

    expect(lastOf(after(hello(), { type: "cast", cast }))).toBe("Lily now talks about boats.");
  });

  test("opens a chapter without the comma of its first words", () => {
    const chapter = { type: "chapter", chapter: 2, opening: "One day," };

    expect(lastOf(after(hello(), chapter))).toBe("Chapter 2 · One day");
  });
});
