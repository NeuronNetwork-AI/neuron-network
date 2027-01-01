const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage, reply } = require("./page.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';
const model = (over = {}) => ({ id: "smol", name: "SmolLM2", line: "A small model.", hosts: 1, ...over });

async function open(answer) {
  const page = loadPage({ html: "models/index.html", scripts: ["models/models.js"], url: "https://neuronnetwork.dev/models/", fetch: answer });
  await page.settle();
  return page;
}
const listing = (models, secs = 300) => open(() => reply(200, { models, window: secs }));

const hostCases = [
  ["a model whose machines weren't counted says so", null, "Machines not counted right now"],
  ["a model with no machine says none hosts it", 0, "No machine hosts it now"],
  ["a model with one machine says so in the singular", 1, "1 machine hosts it now"],
  ["a model with many machines counts them", 1200, "1,200 machines host it now"],
];
for (const [name, hosts, expected] of hostCases) {
  test(name, async () => {
    const page = await listing([model({ hosts })]);

    assert.equal(page.$(".mod__hosts").textContent, expected);
  });
}

test("markup in a model's name and line is shown as text", async () => {
  const page = await listing([model({ name: HOSTILE, line: HOSTILE })]);

  assert.deepEqual([page.$(".mod__name").textContent, page.$(".mod__line").textContent, page.$$("[data-list] img")], [HOSTILE, HOSTILE, []]);
});

test("a model's id can't add anything to the terminal link", async () => {
  const page = await listing([model({ id: 'a&x=1"#y' })]);

  assert.equal(page.$(".btn--primary").href, "../terminal/?model=a%26x%3D1%22%23y");
});

test("a model the Terminal doesn't offer has no link to it, and still says how many machines host it", async () => {
  const page = await listing([model({ id: "9xQe", name: "Model 9xQe…VFin", line: "", chat: false, hosts: 0 }), model({ chat: true })]);

  assert.deepEqual(
    page.$$(".mod").map((card) => [card.querySelector(".mod__name").textContent, card.querySelector(".mod__hosts").textContent, card.querySelectorAll(".btn--primary").length]),
    [
      ["Model 9xQe…VFin", "No machine hosts it now", 0],
      ["SmolLM2", "1 machine hosts it now", 1],
    ],
  );
});

test("the counting window is written in minutes", async () => {
  const page = await listing([model()], 600);

  assert.equal(page.$("[data-window]").textContent, "10");
});

test("a chain with no model running says so", async () => {
  const page = await listing([]);

  assert.deepEqual([page.$("[data-note]").textContent, page.$("[data-list]").hidden], ["No model is running on the chain right now.", true]);
});

const failures = [
  ["a terminal without a model list says models aren't listed", () => reply(404, {}), "The models aren't listed right now."],
  ["a list that isn't JSON says it didn't load", () => reply(200, "<html>"), "The list didn't load. This page tries again every half minute."],
  ["a list that can't be reached says it didn't load", () => Promise.reject(new TypeError("down")), "The list didn't load. This page tries again every half minute."],
];
for (const [name, answer, expected] of failures) {
  test(name, async () => {
    const page = await open(answer);

    assert.equal(page.$("[data-note]").textContent, expected);
  });
}

test("a failed refresh keeps the models already shown", async () => {
  const answers = [reply(200, { models: [model()], window: 300 }), reply(503, {})];
  const page = await open(() => answers.shift());

  page.intervals[0].fn();
  await page.settle();

  assert.deepEqual([page.requests.length, page.$("[data-list]").hidden, page.$$(".mod").length], [2, false, 1]);
});
