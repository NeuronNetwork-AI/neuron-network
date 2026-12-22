const test = require("node:test");
const assert = require("node:assert/strict");
const { openTerminal } = require("./terminal-page.cjs");
const { reply } = require("./page.cjs");

test("a saved choice of the removed terminal view is cleared", async () => {
  const page = await openTerminal({ local: { "neuron.cli.view": "term", "neuron.cli.rail": "1" } });

  assert.deepEqual([page.window.localStorage.getItem("neuron.cli.view"), page.window.localStorage.getItem("neuron.cli.rail")], [null, "1"]);
});

test("a model named in the address is the one chosen", async () => {
  const page = await openTerminal({ search: "?model=qwen" });

  await page.say("hello");

  assert.deepEqual(page.posted(), [{ text: "hello", model: "qwen" }]);
});

test("a model in the address that isn't offered falls back to the first one", async () => {
  const page = await openTerminal({ search: "?model=gpt" });

  await page.say("hello");

  assert.deepEqual(page.posted(), [{ text: "hello", model: "smol" }]);
});

test("picking another model in the menu sends the next message to it", async () => {
  const page = await openTerminal();
  page.$("[data-pick]").click();
  page.$$(".menu__model")[1].click();

  await page.say("hello");

  assert.deepEqual(page.posted(), [{ text: "hello", model: "qwen" }]);
});

test("a saved list of recent conversations that isn't a list is ignored", async () => {
  const page = await openTerminal({ local: { "neuron.cli.recents": "{broken" } });

  assert.equal(page.$("[data-recents-box]").hidden, true);
});

test("a chain with no model running says so in the box", async () => {
  const page = await openTerminal({ models: [] });

  assert.equal(page.$("[data-input]").placeholder, "No model is running right now");
});

const down = [
  ["a terminal that isn't open closes the box", () => reply(404, {}), "Closed"],
  ["a terminal that can't be reached closes the box", () => Promise.reject(new TypeError("down")), "Can't reach it"],
];
for (const [name, answer, label] of down) {
  test(name, async () => {
    const page = await openTerminal({ fetch: answer, globals: { EventSource: class {} } });

    assert.deepEqual([page.$("[data-input]").disabled, page.$("[data-pill-label]").textContent], [true, label]);
  });
}
