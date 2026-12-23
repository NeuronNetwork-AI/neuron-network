const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage, reply } = require("./page.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';
const KEY = "AbcdEFGHijklMNOPqrstUVWXyz";
const asked = { key: KEY, job: "writes", since: null, step: "asked" };
const linked = { key: KEY, job: "writes", since: "2026-12-19T12:00:00Z", step: "linked" };
const reporting = { key: KEY, job: "checks", since: "2026-12-19T12:00:00Z", matched: 1, needs: 3 };

async function showing(...pending) {
  const page = loadPage({
    html: "operators/index.html",
    scripts: ["operators/list.js", "operators/operators.js"],
    url: "https://neuronnetwork.dev/operators/",
    fetch: () => reply(200, { at: "2026-12-20T12:00:00Z", count: 0, active: 0, reports: 0, list: [], writers: [], pending }),
  });
  await page.settle();
  return page;
}
const cells = (page) => page.$("[data-rows] tr").children.map((td) => td.textContent);
function numbers(page) {
  page.$("[data-rows] .key").click();
  return page.$$("[data-info-facts] dt").map((dt, i) => [dt.textContent, page.$$("[data-info-facts] dd")[i].textContent]);
}

const CASES = [
  ["a machine that asked to join", asked, "Writes answers"],
  ["a machine linked to a wallet", linked, "Writes answers"],
  ["a node whose reports are being matched", reporting, "Checks the chain"],
];
for (const [who, operator, job] of CASES) {
  test(`${who} is listed as pending, with its job and no work yet`, async () => {
    const page = await showing(operator);

    assert.deepEqual(cells(page), ["Abcd…WXyz", job, "", "Pending"]);
  });
}

test("while the only operators are pending, the list shows them and doesn't say nobody is here", async () => {
  const page = await showing(asked, { ...linked, key: "Second" });

  assert.deepEqual([page.$("[data-empty]").hidden, page.$("[data-table-box]").hidden], [true, false]);
  assert.equal(page.$("[data-counts]").textContent, "0 operators · 2 pending · 0 answers written · 0 reports");
});

test("with nobody on their way in, the count says nothing about them", async () => {
  const page = await showing();

  assert.equal(page.$("[data-counts]").textContent, "0 operators · 0 answers written · 0 reports");
});

test("opening a pending machine shows the day it was linked", async () => {
  assert.deepEqual(numbers(await showing(linked)), [["Status", "Pending"], ["Since", "Dec 19, 2026"]]);
});

test("opening a machine that only asked shows no day", async () => {
  assert.deepEqual(numbers(await showing(asked)), [["Status", "Pending"]]);
});

test("markup in a pending machine's address is shown as text", async () => {
  const page = await showing({ ...asked, key: HOSTILE });

  numbers(page);

  assert.equal(page.$("[data-info-key]").textContent, HOSTILE);
  assert.deepEqual([page.$$("[data-rows] img"), page.$$("[data-info] img")], [[], []]);
});
