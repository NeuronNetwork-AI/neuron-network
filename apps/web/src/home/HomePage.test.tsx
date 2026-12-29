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
  it("sends the reader to the terminal or to the code", () => {
    open();

    const hero = within(
      screen.getByRole("region", { name: "A decentralized network for verifiable AI" }),
    );
    const links = hero
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]);

    expect(links).toEqual([
      ["Ask the model a question", "/terminal/"],
      ["View on GitHub", "https://github.com/NeuronNetwork-AI/neuron-network"],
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

  it("puts the headline away once the reader is past it, and brings it back at the top", () => {
    const sight = fakeSight();
    open();
    const isHeadlineAway = () => found("#top")?.classList.contains("is-passed");
    expect(isHeadlineAway()).toBe(false);

    act(() => sight.reach(document.querySelectorAll(".how__step")[0]));
    expect(isHeadlineAway()).toBe(true);

    act(() => sight.reach(found("#top")));
    expect(isHeadlineAway()).toBe(false);
  });

  it("keeps every step readable in a browser that can't tell where the reader is", () => {
    open();

    expect(found("#how")?.classList.contains("is-followed")).toBe(false);
  });

  it("is at the last step below the section, even when a flick skips every step", () => {
    const sight = fakeSight();
    open();

    act(() => sight.reach(screen.getByRole("contentinfo")));

    expect(currentStep()).toBe("The math");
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
  it("shows the lines it is told, and says when they are only earlier ones", () => {
    const feeds = fakeFeeds();
    open(fakeEnvironment({ openFeed: feeds.open }));
    expect(screen.getByText("Lines from earlier in the story.")).toBeDefined();

    act(() => {
      feeds.tell({ type: "turn", n: 1, who: "narrator", kind: "narration" });
      feeds.tell({ type: "text", n: 1, text: "Rain begins." });
    });

    expect(found(".lines")?.textContent).toBe("NarratorRain begins.");
    expect(screen.queryByText("Lines from earlier in the story.")).toBeNull();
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

describe("the code", () => {
  it("leads to the repository, the quickstart and the way to help", () => {
    open();

    const code = within(screen.getByRole("region", { name: "The code is open source" }));

    expect(code.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "https://github.com/NeuronNetwork-AI/neuron-network",
      "https://github.com/NeuronNetwork-AI/neuron-network",
      "/docs/quickstart.html",
      "https://github.com/NeuronNetwork-AI/neuron-network/blob/main/CONTRIBUTING.md",
    ]);
  });
});

describe("the questions", () => {
  it("opens the first one, so an answer is always beside them", () => {
    open();

    const opened = [...document.querySelectorAll("details[open] summary")];

    expect(opened.map((question) => question.textContent)).toEqual(["What is Solana?"]);
  });
});
