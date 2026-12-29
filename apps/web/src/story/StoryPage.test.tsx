import { act, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vite-plus/test";
import { end, hello, turn } from "./testing/events.ts";
import { drop, FakeFeed, say } from "./testing/fakeFeed.ts";
import { json, stubServer } from "./testing/fakeServer.ts";
import { renderStory, textOf, textsOf } from "./testing/renderStory.tsx";

const RECORDING = { recorded: "2026-11-23T10:00:00Z", events: [{ ...hello(), t: 1 }] };

const lines = () => textsOf(".log .l__body");
const label = () => textOf(".live-mark > span");

async function replaying(recorded: () => Response, health = () => json({}, 503)) {
  vi.useFakeTimers();
  stubServer(({ url }) => (url.endsWith("recorded.json") ? recorded() : health()));
  renderStory();
  drop();
  await act(() => vi.advanceTimersByTimeAsync(0));
}

describe("the live story", () => {
  test("shows lines as they are told", () => {
    renderStory();

    say(hello(), turn(1), end(1, "Hi"));

    expect(lines()).toEqual(['"Hi"']);
    expect(label()).toBe("Live on your computer");
    expect(textOf("[data-foot-model]")).toContain("Model Model X (2.0 MB)");
  });

  test("carries on after a message it cannot read", () => {
    renderStory();

    say(hello(), "{", { type: "turn" }, turn(1), end(1, "Hi"));

    expect(lines()).toEqual(['"Hi"']);
  });

  test("has no take-part bar when the feed takes neither", () => {
    renderStory();

    say(hello({ cast: [hello().cast[0]] }));

    expect(document.querySelectorAll(".who")).toHaveLength(1);
    expect(document.querySelector(".bar")?.hasAttribute("hidden")).toBe(true);
  });

  test("keeps its lines when the same run of the story comes back", () => {
    renderStory();
    say(hello(), turn(1), end(1, "Hi"));

    drop();
    expect(label()).toBe("Reconnecting");
    say(hello({ resume: true }));

    expect(label()).toBe("Live on your computer");
    expect(lines()).toEqual(['"Hi"']);
  });

  test("starts the log again for a different run", () => {
    renderStory();
    say(hello(), turn(1), end(1, "Hi"));

    say(hello({ run: "r2", resume: true }));

    expect(lines()).toEqual([]);
  });

  test("says it is updating after a pause, not reconnecting", () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    renderStory();

    say(hello());
    now = 5000;
    say({ type: "pause" });
    drop();

    expect(label()).toBe("Updating");
  });
});

describe("strangers' and the model's words", () => {
  const MARKUP = '<img src=x onerror="1">';

  test("are shown as text wherever they appear", () => {
    renderStory();
    const cast = [
      {
        ...hello().cast[0],
        name: MARKUP,
        handle: MARKUP,
        persona: MARKUP,
        traits: [MARKUP],
        color: MARKUP,
      },
    ];
    const reader = { name: MARKUP, about: MARKUP, by: MARKUP, wallet: "w" };
    const guest = { name: MARKUP, about: MARKUP, step: "arrives", by: MARKUP };
    const model = { ...hello().model, name: MARKUP };

    say(hello({ cast, readers: [reader], model }));
    say(turn(1, { who: "guest", name: MARKUP, guest, ask: { id: 1, by: MARKUP, text: MARKUP } }));
    say({ type: "text", n: 1, text: MARKUP }, { type: "chapter", chapter: 2, opening: MARKUP });

    say(end(1, MARKUP, { who: "guest" }), {
      type: "cast",
      cast: [{ id: "lily", traits: [`${MARKUP}!`] }],
    });

    expect(document.querySelectorAll("main img, footer img")).toHaveLength(0);
    expect(textOf(".who__name")).toBe(MARKUP);
    expect(textOf("[data-foot-model]")).toContain(MARKUP);
    expect(textsOf(".log .l__who")).toContain(MARKUP);
    expect(textsOf(".log .l__body")).toContain(`"${MARKUP}"`);
    expect(textOf(".log")).toContain("now talks about <img");
  });
});

describe("without a live feed", () => {
  test("replays the recording and names its day", async () => {
    await replaying(() => json(RECORDING));

    expect(label()).toBe("Replay of 2026-11-23");
    expect(screen.getByText(/Replaying a session recorded on 2026-11-23\./)).toBeTruthy();
  });

  test("says it is offline when the recording is not JSON", async () => {
    await replaying(() => new Response("<html>"));

    expect(label()).toBe("Offline");
    expect(textOf(".log")).toBe("No live feed and no recording found (run npm run api).");
  });

  test("goes back to the feed once it answers", async () => {
    await replaying(
      () => json(RECORDING),
      () => json({ status: "ok" }),
    );

    await act(() => vi.advanceTimersByTimeAsync(5000));

    expect(FakeFeed.opened).toHaveLength(2);
  });

  test("plays one recording at a time when the feed answers and drops again", async () => {
    const line = (n: number) => [
      { ...turn(n), t: n * 2500 },
      { ...end(n, `line ${n}`), t: n * 2500 },
    ];
    const events = [{ ...hello(), t: 0 }, ...[1, 2, 3, 4].flatMap(line)];
    await replaying(
      () => json({ ...RECORDING, events }),
      () => json({ status: "ok" }),
    );
    await act(() => vi.advanceTimersByTimeAsync(5000));

    drop();
    await act(() => vi.advanceTimersByTimeAsync(3500));

    expect(lines()).toEqual(['"line 1"']);
  });
});
