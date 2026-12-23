const test = require("node:test");
const assert = require("node:assert/strict");
const { openTerminal } = require("./terminal-page.cjs");

const FREE = { id: "smol", name: "SmolLM2", line: "A small model." };
const HOLDERS = { id: "big", name: "Qwen3 4B", line: "4 billion parameters.", holders: true };
const PAST = "2020-01-02T09:30:00Z";
const FUTURE = "2099-03-04T09:30:00Z";

function aboutHolders(page) {
  page.$("[data-pick]").click();
  return page.texts(".menu__about")[1];
}
function windowSays(page) {
  page.$("[data-wallet-icon]").click();
  return page.$("[data-wallet-lede]").textContent;
}

const CASES = [
  ["with no minimum", {}, "Your wallet only has to hold NEURON."],
  ["with a minimum and no start time", { minUsd: 50 }, "Hold $50 of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops."],
  ["whose minimum has started", { minUsd: 50, minFrom: PAST }, "Hold $50 of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops."],
  ["whose minimum starts later", { minUsd: 50, minFrom: FUTURE }, "Your wallet only has to hold NEURON. From 4 Mar, 09:30 UTC, hold $50 of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops."],
  ["whose minimum has cents", { minUsd: 12.5 }, "Hold $12.50 of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops."],
];
for (const [which, minimum, rule] of CASES) {
  test(`the list and the wallet window say a holders' model ${which} costs nothing, and what the wallet has to hold`, async () => {
    const page = await openTerminal({ models: [FREE, { ...HOLDERS, ...minimum }] });

    assert.equal(aboutHolders(page), `4 billion parameters. It costs nothing to use. ${rule}`);
    assert.equal(windowSays(page), `Qwen3 4B costs nothing to use. ${rule} Connect yours and approve one message, and the terminal checks what it holds.`);
  });
}

test("a model open to everyone has only its own line in the list", async () => {
  const page = await openTerminal({ models: [FREE, HOLDERS] });

  page.$("[data-pick]").click();

  assert.equal(page.texts(".menu__about")[0], "A small model.");
});

test("the wallet window names the model that stays open to a reader with no NEURON", async () => {
  const page = await openTerminal({ models: [HOLDERS, FREE] });

  windowSays(page);

  assert.deepEqual([page.$("[data-wallet-foot]").hidden, page.$("[data-wallet-free]").textContent], [false, "SmolLM2"]);
});

test("with no model open to everyone, the wallet window offers none", async () => {
  const page = await openTerminal({ models: [HOLDERS] });

  windowSays(page);

  assert.equal(page.$("[data-wallet-foot]").hidden, true);
});
