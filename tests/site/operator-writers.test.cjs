const test = require("node:test");
const assert = require("node:assert/strict");
const { card, keys, showing } = require("./operators-page.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';
const cells = (page) => page.$$("[data-rows] tr").map((tr) => tr.children.map((td) => td.textContent));

test("a card that writes answers is listed with its job, its work and that it takes work", async () => {
  const page = await showing([card()]);

  assert.deepEqual(cells(page), [["Abcd…WXyz", "Writes answers", "1,200 answers", "Taking work"]]);
});

test("a card that is out is listed as out and set back", async () => {
  const page = await showing([card({ out: true, wrong: 3 })]);

  assert.deepEqual([cells(page)[0][3], page.$("[data-rows] tr").className], ["Out after three wrong answers", "is-quiet"]);
});

test("opening a card shows its whole address and what it wrote, was late with and got wrong", async () => {
  const page = await showing([card()]);

  page.$("[data-rows] .key").click();

  assert.deepEqual([page.$("[data-info]").open, page.$("[data-info-key]").textContent], [true, "AbcdEFGHijklMNOPqrstUVWXyz"]);
  assert.deepEqual(page.$$("[data-info-facts] dd").map((n) => n.textContent), ["1,200", "3", "2", "Taking work"]);
});

test("a click anywhere on a card's row opens its numbers", async () => {
  const page = await showing([card()]);

  page.$('[data-rows] td[data-label="Work"]').click();

  assert.equal(page.$("[data-info]").open, true);
});

test("markup in a card's address is shown as text in the list and in its numbers", async () => {
  const page = await showing([card({ key: HOSTILE })]);

  page.$("[data-rows] .key").click();

  assert.deepEqual([keys(page), page.$("[data-info-key]").textContent], [['<img…1)">'], HOSTILE]);
  assert.deepEqual([page.$$("[data-rows] img"), page.$$("[data-info] img")], [[], []]);
});

test("the count over the list says one operator and one answer without an s", async () => {
  const page = await showing([card({ written: 1 })]);

  assert.equal(page.$("[data-counts]").textContent, "1 operator · 1 answer written · 0 reports");
});

for (const [cards, said] of [[1, "1 GPU"], [8, "8 GPUs"]]) {
  test(`a machine that writes on ${cards} says "${said}" under its answers, and not in the counts over the list`, async () => {
    const page = await showing([card({ cards })]);

    assert.equal(cells(page)[0][2], `1,200 answers${said}`);
    assert.equal(page.$("[data-counts]").textContent, "1 operator · 1,200 answers written · 0 reports");
  });
}

test("a machine's numbers give its cards as its own word", async () => {
  const page = await showing([card({ cards: 8 })]);

  page.$("[data-rows] .key").click();

  assert.deepEqual([page.$("[data-info-facts] dt").textContent, page.$("[data-info-facts] dd").textContent], ["GPUs", "8, as the machine says"]);
});

const GIB = 1_073_741_824;
for (const [what, over, shown] of [
  ["cards with memory of their own", { cards: 8, cardBytes: 96 * GIB }, "8 GPUs (96 GB)"],
  ["a card that shares the machine's memory", { cards: 1, cardBytes: 16 * GIB, shared: true }, "1 GPU (16 GB shared)"],
  ["over a thousand GB", { cards: 64, cardBytes: 1536 * GIB }, "64 GPUs (1,536 GB)"],
  ["memory between two whole numbers of GB", { cards: 1, cardBytes: 11.5 * GIB }, "1 GPU (12 GB)"],
  ["cards whose memory isn't said", { cards: 3, shared: true }, "3 GPUs"],
]) {
  test(`a machine with ${what} is listed as ${shown}`, async () => {
    const page = await showing([card(over)]);

    assert.equal(cells(page)[0][2], `1,200 answers${shown}`);
  });
}

test("a machine's numbers give its cards' memory as its own word", async () => {
  const page = await showing([card({ cards: 1, cardBytes: 16 * GIB, shared: true })]);

  page.$("[data-rows] .key").click();

  assert.equal(page.$("[data-info-facts] dd").textContent, "1 (16 GB shared), as the machine says");
});

test("a machine that says memory and no cards shows neither", async () => {
  const page = await showing([card({ cards: 0, cardBytes: 16 * GIB })]);

  page.$("[data-rows] .key").click();

  assert.deepEqual([cells(page)[0][2], page.$("[data-info-facts] dt").textContent], ["1,200 answers", "Answers written"]);
});

test("a machine that hasn't said how many cards it has shows no count of them", async () => {
  const page = await showing([card({ cards: 0 })]);

  page.$("[data-rows] .key").click();

  assert.deepEqual([cells(page)[0][2], page.$("[data-info-facts] dt").textContent], ["1,200 answers", "Answers written"]);
});

test("a machine finding its way back after an update is listed as reconnecting", async () => {
  const page = await showing([card({ reconnecting: true })]);

  page.$("[data-rows] .key").click();

  assert.equal(cells(page)[0][3], "Reconnecting");
  assert.equal(page.$$("[data-info-facts] dd").at(-1).textContent, "Reconnecting after an update");
});
