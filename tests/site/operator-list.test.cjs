const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage, reply } = require("./page.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';
const node = (over = {}) => ({ key: "NodeKeyAAAAAAAAAAAAAAAAAAAAzzzz", first: "2026-12-01T12:00:00Z", last: "2026-12-20T11:55:00Z", active: true, reports: 4, slot: 5000, checked: 1200, agrees: true, disagrees: null, solana: 4000, answers: null, ...over });
const listOf = (list, over = {}) => ({ at: "2026-12-20T12:00:00Z", count: list.length, active: list.length, reports: 4, list, ...over });

async function open(answer) {
  const page = loadPage({ html: "operators/index.html", scripts: ["operators/operators.js"], url: "https://neuronnetwork.dev/operators/", fetch: answer });
  await page.settle();
  return page;
}
const openWith = (...nodes) => open(() => reply(200, listOf(nodes)));
const column = (page, label) => page.$(`[data-rows] td[data-label="${label}"]`).textContent;

test("a version 1 report says nothing about the model's answers", async () => {
  const page = await openWith(node({ answers: null }));

  assert.equal(column(page, "Blocks run again"), "1,200");
});

const answerCases = [
  ["a version 2 report that ran the answers says it checked every one", { checked: true, from: 10 }, "1,200checked every answer"],
  ["a version 2 report that did not says it took them as recorded", { checked: false, from: null }, "1,200took answers as recorded"],
  ["a version 3 node told to check none says it took them as recorded", { mode: "none", seen: 40, run: 0 }, "1,200took answers as recorded"],
  ["a version 3 node that has run none yet says so", { mode: "all", seen: 40, run: 0 }, "1,200checked no answers yet"],
  ["a version 3 node that ran every answer it saw says so", { mode: "all", seen: 40, run: 40 }, "1,200checked every answer"],
  ["a version 3 node that ran a third says 1 in 3", { mode: "sample", seen: 3000, run: 1000 }, "1,200checked 1 in 3 answers"],
  ["a version 3 node that ran one of 2500 writes the number with a comma", { mode: "sample", seen: 2500, run: 1 }, "1,200checked 1 in 2,500 answers"],
];
for (const [name, answers, expected] of answerCases) {
  test(name, async () => {
    const page = await openWith(node({ answers }));

    assert.equal(column(page, "Blocks run again"), expected);
  });
}

const resultCases = [
  ["a node that matches is marked as the same, at its block", {}, "Same as oursat block 5,000"],
  ["a node that says it differs is marked unconfirmed, at the block it names", { agrees: false, disagrees: 812 }, "Says it differsat block 812not confirmed"],
  ["a node whose block is not ours is marked unconfirmed", { agrees: false }, "Not the same as oursat block 5,000not confirmed"],
  ["a report with no block of ours to hold it against is not compared", { agrees: null }, "Not comparedat block 5,000"],
];
for (const [name, over, expected] of resultCases) {
  test(name, async () => {
    const page = await openWith(node(over));

    assert.equal(column(page, "Its result"), expected);
  });
}

test("a node that has matched no checkpoint on Solana is not compared", async () => {
  const page = await openWith(node({ solana: null }));

  assert.equal(column(page, "Solana"), "Not compared");
});

test("the last report's age is counted by the server's clock", async () => {
  const page = await openWith(node({ last: "2026-12-20T11:55:00Z" }));

  assert.equal(column(page, "Last report"), "5 min ago");
});

test("markup in an operator's key is shown as text", async () => {
  const page = await openWith(node({ key: HOSTILE }));

  assert.deepEqual([page.$("[data-rows] .key").title, page.$$("[data-rows] img")], [HOSTILE, []]);
});

test("an empty list says no operator is listed yet", async () => {
  const page = await open(() => reply(200, listOf([])));

  assert.deepEqual([page.$("[data-note]").textContent, page.$("[data-table-box]").hidden], ["No operator is listed yet. A new one shows up here after three reports that match our blocks.", true]);
});

test("a list cut short says how many there are in all", async () => {
  const page = await open(() => reply(200, listOf([node()], { count: 1500 })));

  assert.equal(page.$("[data-more]").textContent, "Showing 1 of 1,500. The log has them all.");
});

const failures = [
  ["a server not collecting reports is said plainly", () => reply(404, {}), "Reports aren't being collected right now."],
  ["a list that isn't JSON offers to try again", () => reply(200, "<html>"), "The list didn't load. This page tries again every minute. Try again"],
  ["a list that can't be reached offers to try again", () => Promise.reject(new TypeError("down")), "The list didn't load. This page tries again every minute. Try again"],
];
for (const [name, answer, expected] of failures) {
  test(name, async () => {
    const page = await open(answer);

    assert.equal(page.$("[data-note]").textContent, expected);
  });
}

test("a failed refresh keeps the list already on the page", async () => {
  const answers = [reply(200, listOf([node()])), reply(503, {})];
  const page = await open(() => answers.shift());

  page.intervals[0].fn();
  await page.settle();

  assert.deepEqual([page.requests.length, page.$("[data-table-box]").hidden, page.$$("[data-rows] .key").length], [2, false, 1]);
});

test("trying again after a failure shows the list", async () => {
  const answers = [reply(503, {}), reply(200, listOf([node()]))];
  const page = await open(() => answers.shift());

  page.fire(page.$(".again"), "click");
  await page.settle();

  assert.equal(page.$$("[data-rows] .key").length, 1);
});
