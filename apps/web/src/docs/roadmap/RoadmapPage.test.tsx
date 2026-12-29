import { screen, within } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { renderPage } from "../../testing/renderPage.tsx";
import { ROAD_STEPS } from "./roadScenes.ts";
import { RoadmapPage } from "./RoadmapPage.tsx";

const stepsUnder = (stage: string) =>
  within(screen.getByRole("region", { name: stage }))
    .getAllByRole("group")
    .map((step) => [within(step).getByRole("heading").textContent, step.hasAttribute("open")]);

test("every step starts closed, under its stage and in order", () => {
  renderPage(<RoadmapPage />);

  const stages = { done: stepsUnder("Done"), now: stepsUnder("Now"), next: stepsUnder("Next") };

  expect(stages).toEqual({
    done: [
      ["A language model on Solana", false],
      ["A chain built for AI", false],
      ["A story written on chain around the clock", false],
      ["A model 1,000 times bigger", false],
      ["Readers take part in the story", false],
      ["The model on Solana's main network", false],
      ["Anyone can check every block", false],
      ["Graphics cards can join the network", false],
      ["A model with 4 billion parameters", false],
    ],
    now: [["Private mode", false]],
    next: [
      ["H100s and other servers", false],
      ["Choosing a model", false],
      ["Tools for building apps", false],
      ["Neuron Network's main network", false],
    ],
  });
});

test("the story on Solana's explorer opens in a new tab and says where it goes", () => {
  renderPage(<RoadmapPage />);

  const link = screen.getByRole("link", { name: /See the story/, hidden: true });

  expect(link.textContent).toBe("See the story on Solana's explorer (opens Solana Explorer)");
  expect([link.getAttribute("href"), link.getAttribute("target")]).toEqual([
    "https://explorer.solana.com/address/FXKxzetRUCa6y7UesJwdZQPxVGLdesUCRcDwRTFDagkx",
    "_blank",
  ]);
});

test("the roadmap has no On this page list and no links on its headings", () => {
  renderPage(<RoadmapPage />);

  const main = screen.getByRole("main");

  expect(within(main).getByRole("heading", { name: "Done" }).id).toBe("done-h");
  expect(within(main).queryByRole("link", { name: "Link to Done" })).toBeNull();
  expect(screen.queryByText("On this page")).toBeNull();
});

test("no two steps share a drawing", () => {
  const drawings = new Set(ROAD_STEPS.map(({ icon }) => icon));

  expect(drawings.size).toBe(14);
});
