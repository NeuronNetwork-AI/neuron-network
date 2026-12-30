import { describe, expect, it, vi } from "vite-plus/test";
import { createSignals } from "../signals.ts";
import { fakeFeeds } from "../testing/fakeStage.ts";
import { startStory } from "./startStory.ts";
import { ValueStore } from "../../state/ValueStore.ts";
import { UNHEARD } from "./storyState.ts";

const HELLO = {
  type: "hello",
  run: 7,
  guests: true,
  cast: [{ id: "lily", name: "Lily", color: "amber" }],
};

function story() {
  vi.useFakeTimers();
  const feeds = fakeFeeds();
  const store = new ValueStore(UNHEARD);
  const signals = createSignals();
  const fired: (string | null)[] = [];
  signals.onFire((word) => fired.push(word));
  const stop = startStory({ address: "", open: feeds.open, store, signals, isStill: false });
  const shown = () => store.state().lines?.map(({ name, text }) => `${name}: ${text}`);
  return { feeds, store, fired, shown, stop };
}

function say(feeds: ReturnType<typeof fakeFeeds>, n: number, text: string) {
  feeds.tell({ type: "turn", n, who: "lily", kind: "speech" });
  feeds.tell({ type: "text", n, text });
  feeds.tell({ type: "end", n, who: "lily", line: text, slots: [41000, 41003] }, `id-${n}`);
}

describe("following the live story", () => {
  it("keeps the starting lines until the story itself arrives", () => {
    const { feeds, store, shown } = story();

    feeds.tell(HELLO);
    expect([shown(), store.state().mark]).toEqual([undefined, "recent"]);
    feeds.tell({ type: "turn", n: 1, who: "lily", kind: "speech" });
    feeds.tell({ type: "text", n: 1, text: 'Look up" she said' });

    expect([shown(), store.state().mark]).toEqual([["Lily: Look up"], "live"]);
  });

  it("notes and fires only for lines written after the recent story", () => {
    const { feeds, store, fired } = story();
    feeds.tell(HELLO);
    say(feeds, 1200, "The old kite.");
    expect([store.state().note, fired]).toEqual([null, []]);

    vi.advanceTimersByTime(1_500);
    say(feeds, 1201, "I can Climb.");

    expect(store.state().note).toBe("Line 1,201, written in blocks 41,000 to 41,003.");
    expect(fired).toEqual(["climb"]);
  });
});

describe("losing the live story", () => {
  it("stops inviting characters when nothing answers, without remembering it", () => {
    const { feeds } = story();

    feeds.latest().handlers.error();

    expect(document.documentElement.classList.contains("no-characters")).toBe(true);
    expect([localStorage.getItem("nn-characters"), feeds.latest().isClosed]).toEqual([null, true]);
  });

  it("gives up after ten silent seconds", () => {
    const { feeds } = story();

    vi.advanceTimersByTime(10_000);

    expect(feeds.latest().isClosed).toBe(true);
  });
});

describe("finding the live story again", () => {
  it("tries again for a visitor who came while nothing answered", () => {
    const { feeds, shown } = story();
    feeds.latest().handlers.error();
    vi.advanceTimersByTime(3_000);
    vi.advanceTimersByTime(10_000);
    expect(feeds.opened.map((feed) => feed.isClosed)).toEqual([true, true]);

    vi.advanceTimersByTime(6_000);
    feeds.tell(HELLO);
    say(feeds, 5, "Hello.");
    vi.advanceTimersByTime(60_000);

    expect(shown()).toEqual(['Lily: "Hello."']);
    expect(feeds.opened).toHaveLength(3);
    expect(document.documentElement.classList.contains("no-characters")).toBe(false);
  });

  it("does not try again once the page is left", () => {
    const { feeds, stop } = story();
    feeds.latest().handlers.error();

    stop();
    vi.advanceTimersByTime(60_000);

    expect(feeds.opened).toHaveLength(1);
  });
});

describe("carrying on after a cut", () => {
  it("opens the feed again from the last line when the browser gives up", () => {
    const { feeds, store } = story();
    feeds.tell(HELLO);
    say(feeds, 5, "Hello.");
    feeds.latest().isGivenUp = true;

    feeds.latest().handlers.error();
    expect(store.state().mark).toBe("reconnecting");
    vi.advanceTimersByTime(3_000);

    expect(feeds.opened.map((feed) => feed.url)).toEqual(["/feed", "/feed?last=id-5"]);
  });
});

describe("what the story panel keeps", () => {
  it("keeps eight lines and drops a turn that came to nothing", () => {
    const { feeds, shown } = story();
    feeds.tell(HELLO);
    for (let n = 1; n <= 9; n += 1) say(feeds, n, `${n}`);
    expect(shown()).toHaveLength(8);
    feeds.tell({ type: "turn", n: 10, who: "narrator", kind: "narration" });

    feeds.tell({ type: "pass", n: 10 });

    expect(shown()?.at(-1)).toBe('Lily: "9"');
    expect(shown()).toHaveLength(7);
  });

  it("carries on after a resume and starts over for a new story", () => {
    const { feeds, shown } = story();
    feeds.tell(HELLO);
    say(feeds, 5, "Hello.");

    feeds.tell({ ...HELLO, resume: true });
    expect(shown()).toHaveLength(1);
    feeds.tell({ ...HELLO, run: 8 });

    expect(shown()).toEqual([]);
  });
});
