import { screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { renderPage } from "../testing/renderPage.tsx";
import { AgentPage } from "./agent/AgentPage.tsx";
import { AskAModelPage } from "./ask-a-model/AskAModelPage.tsx";
import { ConceptsPage } from "./concepts/ConceptsPage.tsx";
import { LlmPage } from "./llm/LlmPage.tsx";
import { OverviewPage } from "./overview/OverviewPage.tsx";
import { QuickstartPage } from "./quickstart/QuickstartPage.tsx";
import { RollupPage } from "./rollup/RollupPage.tsx";
import { SdkPage } from "./sdk/SdkPage.tsx";
import { SecurityPage } from "./security/SecurityPage.tsx";

const headingIds = () =>
  [...document.querySelectorAll("main :is(h2, h3)[id]")].map((heading) => heading.id);

const listedIds = () =>
  [...(screen.getByText("On this page").parentElement?.querySelectorAll("li a") ?? [])].map(
    (link) => link.getAttribute("href"),
  );

test.for([
  ["Overview", OverviewPage, ["layers", "status", "start"]],
  ["Quickstart", QuickstartPage, ["prerequisites", "build", "rollup-tests", "node", "site"]],
  [
    "Allowances and receipts",
    ConceptsPage,
    ["allowances", "requests", "receipts", "tap-for-proof", "settlement"],
  ],
  [
    "Agent plugin",
    AgentPage,
    ["what-it-does", "enable", "config", "private-rpc", "messages", "behaviour", "files"],
  ],
  ["TypeScript SDK", SdkPage, ["example", "accounts", "money", "receipts", "settlement", "events"]],
  ["Ask a model from your app", AskAModelPage, ["install", "funds", "first", "api", "errors"]],
  [
    "Neuron Network",
    RollupPage,
    [
      "kind",
      "sol-infer",
      "measured",
      "node",
      "config",
      "rpc",
      "verify-blocks",
      "explorer",
      "limits",
      "replay",
      "settlement-poster",
      "bridge",
      "not-yet",
    ],
  ],
  [
    "Security",
    SecurityPage,
    [
      "enforced",
      "proven",
      "public",
      "private-payments",
      "rollup",
      "failure",
      "keys",
      "quantum",
      "reviews",
    ],
  ],
  [
    "The language model",
    LlmPage,
    [
      "measured",
      "speed",
      "mainnet",
      "devnet",
      "real-validator",
      "terminal",
      "models",
      "model",
      "stories15m",
      "smollm2",
      "scorecard",
      "integer-math",
      "builds",
      "program",
      "accounts",
      "instructions",
      "run",
      "mainnet-cost",
      "next",
    ],
  ],
] as const)("%s keeps the heading ids other pages link to", ([, Page, expected]) => {
  renderPage(<Page />);

  expect(headingIds()).toEqual(expected);
  expect(listedIds()).toEqual(expected.map((id) => `#${id}`));
});

test("each heading carries a link to itself, named for it", () => {
  renderPage(<ConceptsPage />);

  const link = screen.getByRole("link", { name: "Link to Ask-first requests" });

  expect(link.getAttribute("href")).toBe("#requests");
});
