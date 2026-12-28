import { act, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { ServicesContext } from "../page/services.ts";
import { browserServices } from "../page/assembleServices.ts";
import { HomePage } from "./HomePage.tsx";
import { fakeEnvironment, fakeFeeds, withoutWebGl } from "./testing/fakeStage.ts";
import { fakeSight } from "./testing/fakeSight.ts";

function open(environment = fakeEnvironment()) {
  return render(
    <ServicesContext value={browserServices()}>
      <HomePage environment={() => environment} />
    </ServicesContext>,
  );
}

const found = (selector: string) => document.querySelector(selector);
const currentStep = () => found(".how__step.is-current h3")?.textContent;

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  withoutWebGl();
});

describe("the top of the page", () => {
  it("sends the reader to the terminal or to how it works", () => {
    open();

    const hero = within(screen.getByRole("region", { name: "Verifiable, private AI on Solana" }));
    const links = hero
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]);

    expect(links).toEqual([
      ["Ask it something", "/terminal/"],
      ["See how it works", "#how"],
    ]);
  });
});

describe("how it works", () => {
  it("lights the step in the middle of the screen, and none at the top of the page", () => {
    const sight = fakeSight();
    open();
    const steps = document.querySelectorAll(".how__step");
    expect(currentStep()).toBeUndefined();

    act(() => sight.reach(steps[2]));
    expect(currentStep()).toBe("A block");

    act(() => sight.reach(found("#top")));
    expect(currentStep()).toBeUndefined();
  });

  it("adds the sum the model did once its numbers have loaded", async () => {
    const math = {
      word: "Once",
      inputs: 0,
      x: [2, -3, 4, 1, 1, 1, 5],
      col: [7, 5, -1, 0, 0, 0, 2],
      sum: 5,
    };
    open(fakeEnvironment({ load: async () => new Response(JSON.stringify({ math })) }));

    const sum = await screen.findByText(/more =/);

    expect(sum.textContent).toBe("“Once”: 2×7 + (-3)×5 + 4×(-1) + 1×0 + 1×0 + 1×0 + 1 more = 5");
  });
});

describe("the live story", () => {
  it("shows the lines it is told, and says when they are only recent ones", () => {
    const feeds = fakeFeeds();
    open(fakeEnvironment({ openFeed: feeds.open }));
    expect(screen.getByText("Recent lines from the story.")).toBeDefined();

    act(() => {
      feeds.tell({ type: "turn", n: 1, who: "narrator", kind: "narration" });
      feeds.tell({ type: "text", n: 1, text: "Rain begins." });
    });

    expect(found(".lines")?.textContent).toBe("NarratorRain begins.");
    expect(screen.queryByText("Recent lines from the story.")).toBeNull();
  });

  it("says when it is out of reach after it has started", () => {
    const feeds = fakeFeeds();
    open(fakeEnvironment({ openFeed: feeds.open }));
    act(() => feeds.tell({ type: "turn", n: 1, who: "narrator", kind: "narration" }));
    feeds.latest().isGivenUp = true;

    act(() => feeds.latest().handlers.error());

    expect(screen.getByText("Reconnecting to the story.")).toBeDefined();
  });
});

describe("the questions", () => {
  it("opens the first one, so an answer is always beside them", () => {
    open();

    const opened = [...document.querySelectorAll("details[open] summary")];

    expect(opened.map((question) => question.textContent)).toEqual(["What is Solana?"]);
  });
});
