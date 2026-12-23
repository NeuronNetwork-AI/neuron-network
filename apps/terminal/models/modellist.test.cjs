// node --test apps/terminal/models/modellist.test.cjs
const test = require("node:test");
const assert = require("node:assert");
const { listModels } = require("./modellist.cjs");

const LIST = [
  { id: "tiny", name: "Tiny", line: "The smallest.", address: "A" },
  { id: "mid", name: "Mid", line: "In the middle.", address: "B" },
  { id: "big", name: "Big", line: "The largest.", address: "C" },
];
const addressOf = (e) => e.address;
const ask = (extra) => listModels({ list: LIST, live: new Set(["A", "B", "C"]), hosts: {}, addressOf, ...extra });

test("each model on the list that is live comes with its name, its line and its machines", () => {
  const got = ask({ hosts: { A: 2, B: 1 } });
  assert.deepStrictEqual(got.map((m) => [m.id, m.name, m.line, m.hosts]), [
    ["tiny", "Tiny", "The smallest.", 2],
    ["mid", "Mid", "In the middle.", 1],
    ["big", "Big", "The largest.", 0],
  ]);
});

test("a model nobody hosts has none, which is not the same as not knowing", () => {
  assert.strictEqual(ask({ hosts: {} })[0].hosts, 0);
  assert.strictEqual(ask({ hosts: null })[0].hosts, null);
});

test("a model that is on the list and not live on the chain is left out", () => {
  const got = ask({ live: new Set(["B"]) });
  assert.deepStrictEqual(got.map((m) => m.id), ["mid"]);
});

test("a chain without the lane lists every model of the list", () => {
  assert.strictEqual(ask({ live: null }).length, 3);
});

test("with one model the list has one, and with none live it is empty", () => {
  assert.strictEqual(listModels({ list: [LIST[0]], live: new Set(["A"]), hosts: {}, addressOf }).length, 1);
  assert.deepStrictEqual(ask({ live: new Set() }), []);
});

test("each model comes with the size of its file, and one whose size isn't known says so", () => {
  const got = ask({ sizes: { A: 365666711, C: 4035751933 } });
  assert.deepStrictEqual(got.map((m) => [m.id, m.bytes]), [
    ["tiny", 365666711],
    ["mid", null],
    ["big", 4035751933],
  ]);
  assert.ok(ask({}).every((m) => m.bytes === null));
});

test("a count for a model that is not on the list is not shown", () => {
  assert.strictEqual(ask({ hosts: { Z: 9 } }).length, 3);
});
