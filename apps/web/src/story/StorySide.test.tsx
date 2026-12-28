import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vite-plus/test";
import { ValueStore } from "../state/ValueStore.ts";
import { lineEnds } from "./lineEnds.ts";
import { INITIAL_STORY } from "./state/storyState.ts";
import { hello } from "./testing/events.ts";
import { say } from "./testing/fakeFeed.ts";
import { renderStory, textsOf } from "./testing/renderStory.tsx";

const member = (persona: string, traits: readonly string[]) => ({
  ...hello().cast[0],
  persona,
  traits,
});

const reader = (name: string, playing: boolean) => ({
  name,
  about: "a shy cat who loves kites",
  by: "Sam",
  wallet: `${name}-wallet`,
  lines: 1200,
  playing,
});

describe("the cast", () => {
  test("says what a character likes in a sentence, unless their story already does", () => {
    renderStory();

    say(
      hello({
        cast: [
          member("Lily loves the stars.", ["games", "kites"]),
          { ...member("Max also liked towers.", ["towers"]), id: "max", name: "Max" },
        ],
      }),
    );

    expect(textsOf(".who__persona")).toEqual([
      "Lily loves the stars. Likes games and kites.",
      "Max also liked towers.",
    ]);
  });

  test("keeps readers' characters who wait for a later chapter folded away", () => {
    renderStory();

    say(hello({ cast: [], readers: [reader("Pip", false), reader("Elsa", true)] }));

    const waiting = screen.getByText("1 more in later chapters").closest("details");
    expect(waiting?.open).toBe(false);
    expect(waiting?.querySelector(".who__name")?.textContent).toBe("Pip");
    expect(textsOf(".who__name")).toEqual(["Elsa", "Pip"]);
    expect(textsOf(".who__state")).toEqual(["1,200 lines", "1,200 lines"]);
  });

  test("opens over the story on a phone and closes again", () => {
    renderStory();
    const main = within(screen.getByRole("main"));

    fireEvent.click(main.getByRole("button", { name: "Meet the cast" }));
    const back = main.getByRole("button", { name: "Back to the story" });
    expect(back.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(back);
    expect(main.getByRole("button", { name: "Meet the cast" })).toBeTruthy();
  });
});

test("asking to add a character closes the cast, so the form is in view", () => {
  renderStory();
  const main = within(screen.getByRole("main"));
  fireEvent.click(main.getByRole("button", { name: "Meet the cast" }));

  fireEvent.click(main.getByText("Add a character of your own"));

  expect(main.getByRole("button", { name: "Meet the cast" })).toBeTruthy();
});

test("the thread is told once for each line that ends, and not when the story starts again", () => {
  const story = new ValueStore(INITIAL_STORY);
  const hear = vi.fn();
  lineEnds(story)(hear);
  const count = (lines: number) =>
    story.change({ totals: { lines, tokens: 0, slots: new Set<number>() } });

  count(1);
  story.change({ statsLine: "1 line" });
  count(0);
  count(1);

  expect(hear).toHaveBeenCalledTimes(2);
});
