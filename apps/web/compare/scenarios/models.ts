import type { Scenario } from "../scenario.ts";

const TWO_MODELS = {
  window: 300,
  models: [
    { id: "smol", name: "SmolLM2", line: "A small model that writes the live story.", hosts: 3 },
    { id: "qwen", name: "Qwen", line: "A bigger model.", hosts: 0 },
    { id: "new", name: "Just added", line: "A model added today.", hosts: null },
  ],
};
const LISTED = { "/feed/models": { status: 200, body: TWO_MODELS } };
const ADDRESS = "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz";

export const scenarios: readonly Scenario[] = [
  { name: "models listed", path: "/models/", answers: LISTED },
  {
    name: "models none running",
    path: "/models/",
    answers: { "/feed/models": { status: 200, body: { window: 300, models: [] } } },
  },
  { name: "models not listed", path: "/models/", answers: {} },
  {
    name: "models unreachable",
    path: "/models/",
    answers: { "/feed/models": { status: 500, body: {} } },
  },
  {
    name: "models with no wallet to connect",
    path: "/models/",
    answers: LISTED,
    act: async (page) => {
      const menu = page.getByRole("button", { name: "Menu" });
      if (await menu.isVisible()) await menu.click();
      await page.getByRole("button", { name: "Connect a Solana wallet" }).click();
    },
  },
  {
    name: "models with a wallet that did not come back",
    path: "/models/",
    answers: LISTED,
    storage: { "neuron.wallet": "Gone", "neuron.wallet.address": ADDRESS },
    act: (page) => page.waitForTimeout(1_500),
  },
];
