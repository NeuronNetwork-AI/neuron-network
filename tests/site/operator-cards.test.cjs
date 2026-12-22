const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage } = require("./page.cjs");

const card = (over = {}) => ({ key: "AbcdEFGHijklMNOPqrstUVWXyz", written: 12, late: 1, wrong: 0, out: false, ...over });
const HOSTILE = '<img src=x onerror="alert(1)">';

function showing(writers) {
  const page = loadPage({ html: "operators/index.html", scripts: ["operators/cards.js"], url: "https://neuronnetwork.dev/operators/" });
  page.document.dispatchEvent(new page.window.CustomEvent("operators:list", { detail: { writers } }));
  return page;
}
const cells = (page) => page.$$("[data-card-rows] tr").map((tr) => tr.children.map((td) => td.textContent));

test("a list that says nothing about cards keeps the section hidden", () => {
  const page = showing(undefined);

  assert.equal(page.$("[data-cards]").hidden, true);
});

test("no invited cards shows the section with nothing in it", () => {
  const page = showing([]);

  assert.deepEqual([page.$("[data-cards]").hidden, page.$("[data-cards-counts]").textContent, cells(page)], [false, "0 invited · 0 answers written", []]);
});

test("one card shows what it wrote, was late with and got wrong", () => {
  const page = showing([card({ written: 1200, late: 3, wrong: 2 })]);

  assert.deepEqual(cells(page), [["Abcd…WXyz", "1,200", "3", "2", "Taking work"]]);
});

test("the answers written by every card are added up", () => {
  const page = showing([card({ written: 900 }), card({ written: 200 })]);

  assert.equal(page.$("[data-cards-counts]").textContent, "2 invited · 1,100 answers written");
});

test("a machine that is out is marked as out", () => {
  const page = showing([card({ out: true })]);

  assert.deepEqual([cells(page)[0][4], page.$("[data-card-rows] tr").className], ["Out after three wrong answers", "is-quiet"]);
});

test("a shortened key keeps the whole key in its title", () => {
  const page = showing([card()]);

  assert.equal(page.$("[data-card-rows] .key").title, "AbcdEFGHijklMNOPqrstUVWXyz");
});

test("markup in a card's key is shown as text", () => {
  const page = showing([card({ key: HOSTILE })]);

  assert.deepEqual([page.$("[data-card-rows] .key").textContent, page.$("[data-card-rows] .key").title, page.$$("[data-card-rows] img")], ['<img…1)">', HOSTILE, []]);
});
