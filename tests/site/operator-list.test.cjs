const test = require("node:test");
const assert = require("node:assert/strict");
const { reply } = require("./page.cjs");
const { listOf, node, open } = require("./operators-page.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';
const openWith = (...nodes) => open(() => reply(200, listOf(nodes)));
const column = (page, label) => page.$(`[data-rows] td[data-label="${label}"]`).textContent;
function numbers(page) {
  page.$("[data-rows] .key").click();
  const [names, values] = ["dt", "dd"].map((tag) => page.$$(`[data-info-facts] ${tag}`).map((n) => n.textContent));
  return Object.fromEntries(names.map((name, i) => [name, values[i]]));
}

test("a version 1 report says nothing about the model's answers", async () => {
  const page = await openWith(node({ answers: null }));

  assert.equal(column(page, "Work"), "1,200 blocks");
});

const answerCases = [
  ["a version 2 report that ran the answers says it checked every one", { checked: true, from: 10 }, "1,200 blockschecked every answer"],
  ["a version 2 report that did not says it took them as recorded", { checked: false, from: null }, "1,200 blockstook answers as recorded"],
  ["a version 3 node told to check none says it took them as recorded", { mode: "none", seen: 40, run: 0 }, "1,200 blockstook answers as recorded"],
  ["a version 3 node that has run none yet says so", { mode: "all", seen: 40, run: 0 }, "1,200 blockschecked no answers yet"],
  ["a version 3 node that ran every answer it saw says so", { mode: "all", seen: 40, run: 40 }, "1,200 blockschecked every answer"],
  ["a version 3 node that ran a third says 1 in 3", { mode: "sample", seen: 3000, run: 1000 }, "1,200 blockschecked 1 in 3 answers"],
  ["a version 3 node that ran one of 2500 writes the number with a comma", { mode: "sample", seen: 2500, run: 1 }, "1,200 blockschecked 1 in 2,500 answers"],
];
for (const [name, answers, expected] of answerCases) {
  test(name, async () => {
    const page = await openWith(node({ answers }));

    assert.equal(column(page, "Work"), expected);
  });
}

const resultCases = [
  ["a node that matches is marked as the same, at its block", {}, "Same as ours", "Same as ours at block 5,000"],
  ["a node that says it differs is marked unconfirmed, at the block it names", { agrees: false, disagrees: 812 }, "Says it differs", "Says it differs at block 812 (not confirmed)"],
  ["a node whose block is not ours is marked unconfirmed", { agrees: false }, "Not the same as ours", "Not the same as ours at block 5,000 (not confirmed)"],
  ["a report with no block of ours to hold it against is not compared", { agrees: null }, "Not compared", "Not compared at block 5,000"],
];
for (const [name, over, status, result] of resultCases) {
  test(name, async () => {
    const page = await openWith(node(over));

    assert.deepEqual([column(page, "Status"), numbers(page)["Its result"]], [status, result]);
  });
}

const verdictCases = [
  ["the odd one out names the block and how many others got ours", { slot: 812, kind: "odd", agree: 2 }, "Odd one outat block 8122 other nodes got ours", "Odd one out at block 812 (2 other nodes got ours)"],
  ["a node others back up says so", { slot: 812, kind: "shared" }, "Says it differsat block 812other nodes say so too", "Says it differs at block 812 (other nodes say so too)"],
  ["a node nobody else has weighed in on stays not confirmed", { slot: 812, kind: "alone" }, "Says it differs", "Says it differs at block 812 (not confirmed)"],
];
for (const [name, verdict, status, result] of verdictCases) {
  test(`among nodes that say a block differs, ${name}`, async () => {
    const page = await openWith(node({ disagrees: 812, verdict }));

    assert.deepEqual([column(page, "Status"), numbers(page)["Its result"]], [status, result]);
  });
}

test("a node's numbers list the blocks where it was the odd one out", async () => {
  const page = await openWith(node({ odd: { at: [812, 4000], after: 3 } }));

  assert.equal(numbers(page)["Odd one out"], "At blocks 812, 4,000. A node is taken off the list at 3 blocks.");
});

test("a node that was never the odd one out has no line about it", async () => {
  const page = await openWith(node({ odd: { at: [], after: 3 } }));

  assert.equal("Odd one out" in numbers(page), false);
});

test("a node finding its way back after an update is listed as reconnecting, not set back as quiet", async () => {
  const page = await openWith(node({ active: false, reconnecting: true }));

  assert.deepEqual([column(page, "Status"), page.$("[data-rows] tr").className], ["Reconnecting", ""]);
  assert.equal(numbers(page).Status, "Reconnecting after an update");
});

test("a node that has gone quiet is set back", async () => {
  const page = await openWith(node({ active: false }));

  assert.equal(page.$("[data-rows] tr").className, "is-quiet");
});

const LARGE = "4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM";
const SMALL = "8fZ3mJ4tJ9Q2mM6Lr3B1oNqgk7kU3vW5aD2sXyHcE1pT";
const taking = (recorded) => node({ answers: { mode: "all", from: 10, seen: 40, run: 40, taken: 7, recorded } });
const withModels = (models, ...nodes) => open((url) => (url.endsWith("/feed/models") ? models() : reply(200, listOf(nodes))));

test("a node with no room for a model names it in the list, and what it does check in its numbers", async () => {
  const names = () => reply(200, { models: [{ address: SMALL, name: "SmolLM2" }, { address: LARGE, name: "Qwen3 4B" }] });

  const page = await withModels(names, taking([LARGE]));

  assert.equal(column(page, "Work"), "1,200 blockschecked every answertakes Qwen3 4B answers as recorded");
  assert.equal(numbers(page).Models, "checks SmolLM2 answers, takes Qwen3 4B answers as recorded (7 answers so far)");
});

for (const [what, models] of [["can't be reached", () => Promise.reject(new TypeError("down"))], ["aren't listed", () => reply(404, {})]]) {
  test(`while the models' names ${what}, a node's model shows by its address and the list still loads`, async () => {
    const page = await withModels(models, taking([LARGE]));

    assert.equal(column(page, "Work"), "1,200 blockschecked every answertakes 4uQe…iofM answers as recorded");
  });
}

test("the models' names aren't asked for while no node needs one", async () => {
  const page = await openWith(node());

  assert.deepEqual(page.requests.map((r) => r.url), ["/feed/operators/list"]);
});

test("a node that has matched no checkpoint on Solana is not compared", async () => {
  const page = await openWith(node({ solana: null }));

  assert.equal(numbers(page).Solana, "Not compared");
});

test("the last report's age is counted by the server's clock", async () => {
  const page = await openWith(node({ last: "2026-12-20T11:55:00Z" }));

  assert.equal(numbers(page)["Last report"], "5 min ago");
});

test("markup in an operator's key is shown as text", async () => {
  const page = await openWith(node({ key: HOSTILE }));

  const { title } = page.$("[data-rows] .key");
  page.$("[data-rows] .key").click();

  assert.deepEqual([title, page.$("[data-info-key]").textContent], [`${HOSTILE}: see its numbers`, HOSTILE]);
  assert.deepEqual([page.$$("[data-rows] img"), page.$$("[data-info] img")], [[], []]);
});

test("a machine that can't check says why in the list, and at which block in its numbers", async () => {
  const page = await openWith(node({ fault: { reason: "no-card", model: "M", slot: 5001 } }));

  assert.equal(column(page, "Status"), "Can't check hereno card could start the model");
  assert.equal(numbers(page)["Its result"], "Can't check here at block 5,001 (no card could start the model)");
});
