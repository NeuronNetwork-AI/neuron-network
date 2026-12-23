import { screen, within } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { renderPage } from "../../testing/renderPage.tsx";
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
      ["An AI that lives on Solana", false],
      ["A chain built for AI", false],
      ["AI writing on chain, nonstop", false],
      ["1,000 times bigger", false],
      ["Readers step into the story", false],
      ["Live on Solana's main network, for good", false],
      ["Anyone can check every block", false],
      ["Your graphics card joins the network", false],
      ["4 billion parameters", false],
    ],
    now: [["Private mode", false]],
    next: [
      ["H100s and other servers", false],
      ["Choosing a model", false],
      ["A place to build", false],
      ["Neuron Network's main network", false],
    ],
  });
});

test("the story on Solana's explorer opens in a new tab and says where it goes", () => {
  renderPage(<RoadmapPage />);

  const link = screen.getByRole("link", { name: /See the story/, hidden: true });

  expect(link.textContent).toBe("See the story on Solana's explorer ↗ (opens Solana Explorer)");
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
