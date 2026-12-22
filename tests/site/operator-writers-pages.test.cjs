const test = require("node:test");
const assert = require("node:assert/strict");
const { card, keys, showing } = require("./operators-page.cjs");

const pager = (page) => [page.$("[data-pager]").hidden, page.$("[data-page-at]").textContent, page.$("[data-prev]").disabled, page.$("[data-next]").disabled];
const numbered = (count) => Array.from({ length: count }, (_, i) => card({ key: `${String(i + 1).padStart(4, "0")}-machine-${"x".repeat(4)}` }));

test("twenty-five operators fit on one page with nothing to turn", async () => {
  const page = await showing(numbered(25));

  assert.deepEqual([keys(page).length, page.$("[data-pager]").hidden], [25, true]);
});

test("the twenty-sixth operator is on a second page, and the buttons stop at each end", async () => {
  const page = await showing(numbered(26));
  const first = pager(page);

  page.$("[data-next]").click();

  assert.deepEqual([first, pager(page)], [[false, "Page 1 of 2", true, false], [false, "Page 2 of 2", false, true]]);
  assert.deepEqual(keys(page), ["0026…xxxx"]);
});

test("a refresh keeps the reader on their page", async () => {
  const page = await showing(numbered(60));
  page.$("[data-next]").click();

  page.intervals[0].fn();
  await page.settle();

  assert.deepEqual([page.requests.length, pager(page)[1]], [2, "Page 2 of 3"]);
});

test("a refresh that leaves the reader's page empty shows the last page there is", async () => {
  const page = await showing(numbered(26), numbered(3));
  page.$("[data-next]").click();

  page.intervals[0].fn();
  await page.settle();

  assert.deepEqual([keys(page).length, page.$("[data-pager]").hidden], [3, true]);
});
