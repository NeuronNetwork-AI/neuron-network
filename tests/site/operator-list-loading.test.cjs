const test = require("node:test");
const assert = require("node:assert/strict");
const { reply } = require("./page.cjs");
const { listOf, node, open } = require("./operators-page.cjs");

test("an empty list invites the reader to be the first, in place of the table", async () => {
  const page = await open(() => reply(200, listOf([])));

  assert.deepEqual(["[data-empty]", "[data-table-box]", "[data-note]", "[data-hint]"].map((part) => page.$(part).hidden), [false, true, true, true]);
});

test("a list cut short says how many there are in all", async () => {
  const page = await open(() => reply(200, listOf([node()], { count: 1500 })));

  assert.equal(page.$("[data-more]").textContent, "The list holds 1 of the 1,500 that check the chain. The log has them all.");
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
