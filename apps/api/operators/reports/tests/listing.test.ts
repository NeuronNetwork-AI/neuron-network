import assert from "node:assert/strict";
import test from "node:test";
import type { Fact } from "../facts.ts";
import { Listing } from "../listing.ts";
import type { Verdict } from "../listing.ts";

const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
const MODEL = "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB";
const TODAY = "2026-12-28";

const said = (key: string, at: string, over: Partial<Fact> = {}): Fact =>
  ({ key, at, id: `${key}${at}`, genesis: CHAIN, since: "2026-12-20", slot: 4982, from: 4000, software: "neuron-node 0.2.0", agrees: true, disagrees: null, fault: null, solana: null, answers: null, ...over });
const listing = (facts: Fact[], over: { oddAfter?: number; today?: string } = {}) => new Listing(facts, { chain: CHAIN, today: TODAY, oddAfter: 3, ...over });
const rowOf = (listed: Listing, key: string) => listed.list().find((row) => row.key === key);
const [YESTERDAY, BEFORE] = ["2026-12-27", "2026-12-26"];
const TWO = [said("a", BEFORE), said("b", BEFORE)];
const differs = (key: string, slot: number, over: Partial<Fact> = {}): Fact => said(key, YESTERDAY, { id: `${key}${slot}`, disagrees: slot, slot: 4990, ...over });

test("the list shows of a machine what its last report says and what its earlier ones add up to", () => {
  const facts = [said("a", BEFORE), said("a", YESTERDAY, { slot: 4990, solana: 4990 })];

  assert.deepEqual(listing(facts).list(), [
    { key: "a", first: "2026-12-20", last: YESTERDAY, active: true, reports: 2, slot: 4990, from: 4000, checked: 990, agrees: true, disagrees: null, disagreed: 0, fault: null, verdict: null, odd: { at: [], after: 3 }, solana: 4990, answers: null, software: "neuron-node 0.2.0" },
  ]);
});

test("a machine counts as running through the day after its last report", () => {
  const active = ["2026-12-28", "2026-12-29"].map((today) => listing([said("a", YESTERDAY)], { today }).info());

  assert.deepEqual(active, [{ operators: 1, active: 1, reports: 1 }, { operators: 1, active: 0, reports: 1 }]);
});

test("running machines come before quiet ones, then by the day they began", () => {
  const facts = [said("quiet", BEFORE, { since: "2026-12-01" }), said("later", YESTERDAY, { since: "2026-12-22" }), said("earlier", YESTERDAY, { since: "2026-12-21" })];

  assert.deepEqual(listing(facts).list().map(({ key }) => key), ["earlier", "later", "quiet"]);
});

const NOT_YET: [what: string, over: Partial<Fact>][] = [
  ["can't check", { fault: { reason: "engine", model: MODEL } }],
  ["has run no block yet", { slot: 4000 }],
  ["names a block we no longer hold", { agrees: null }],
  ["is for another chain", { genesis: MODEL }],
  ["says a block differs", { disagrees: 4983 }],
];
for (const [what, over] of NOT_YET) {
  test(`a machine whose only report ${what} isn't listed`, () => {
    assert.deepEqual(listing([said("a", YESTERDAY, over)]).list(), []);
  });
}

test("a machine is joining from its report of today until a report of it is on the list", () => {
  const waiting = [said("new", TODAY), said("a", TODAY)];
  const joining = listing(TWO).pending(waiting);

  assert.deepEqual(joining, [{ key: "new", job: "checks", since: "2026-12-20" }]);
  assert.deepEqual(listing([...TWO, said("new", YESTERDAY)]).pending([]), []);
});

test("a machine that can't check yet is still joining a day later, and no longer once it has gone quiet or says a block differs", () => {
  const joining = (at: string, over: Partial<Fact> = {}) => listing([said("a", at, { fault: { reason: "engine", model: MODEL }, ...over })]).pending([]).length;

  assert.deepEqual([joining(YESTERDAY), joining(BEFORE), joining(YESTERDAY, { fault: null, agrees: false })], [1, 0, 0]);
});

test("a listed machine that can't check shows why, and nothing is held against it", () => {
  const row = rowOf(listing([...TWO, said("a", YESTERDAY, { fault: { reason: "no-card", model: MODEL } })]), "a");

  assert.deepEqual([row?.fault, row?.disagreed, row?.verdict, row?.odd.at], [{ reason: "no-card", model: MODEL }, 0, null, []]);
});

const EDGES: [what: string, slot: number, verdict: Verdict][] = [
  ["the block another started from, which it never ran", 4000, { slot: 4000, kind: "alone" }],
  ["the first block another ran", 4001, { slot: 4001, kind: "odd", agree: 1 }],
  ["the last block another ran", 4982, { slot: 4982, kind: "odd", agree: 1 }],
  ["the block after the last one another ran", 4983, { slot: 4983, kind: "alone" }],
];
for (const [what, slot, verdict] of EDGES) {
  test(`a block that differs at ${what} is weighed as ${verdict.kind}`, () => {
    assert.deepEqual(rowOf(listing([...TWO, differs("a", slot)]), "a")?.verdict, verdict);
  });
}

test("a block between two runs of one machine, which it never ran, doesn't count as one it got", () => {
  const returning = [said("b", BEFORE, { from: 1000, slot: 2002 }), said("b", YESTERDAY, { from: 4000, slot: 4990 })];

  assert.deepEqual(rowOf(listing([said("a", BEFORE), ...returning, differs("a", 3000)]), "a")?.verdict, { slot: 3000, kind: "alone" });
});

test("a report whose own block isn't ours is weighed at that block", () => {
  assert.deepEqual(rowOf(listing([...TWO, said("a", YESTERDAY, { slot: 4500, agrees: false })]), "a")?.verdict, { slot: 4500, kind: "odd", agree: 1 });
});

test("when two listed machines say the same block differs, it is a disagreement and neither is marked", () => {
  const listed = listing([...TWO, said("c", BEFORE), differs("a", 4500), differs("b", 4500)]);

  assert.deepEqual(["a", "b", "c"].map((key) => [rowOf(listed, key)?.verdict ?? null, rowOf(listed, key)?.odd.at]), [[{ slot: 4500, kind: "shared" }, []], [{ slot: 4500, kind: "shared" }, []], [null, []]]);
});

test("a machine that isn't listed neither shields a listed one nor counts against it", () => {
  const shielding = rowOf(listing([...TWO, differs("a", 4500), differs("new", 4500)]), "a");
  const against = rowOf(listing([said("a", BEFORE), differs("a", 4500), said("new", BEFORE, { fault: { reason: "engine", model: MODEL } })]), "a");

  assert.deepEqual([shielding?.verdict, against?.verdict], [{ slot: 4500, kind: "odd", agree: 1 }, { slot: 4500, kind: "alone" }]);
});

test("a machine leaves the list at the set number of blocks where only it differs, and comes back when another differs there too", () => {
  const two = [...TWO, differs("a", 4500), differs("a", 4501)];
  const three = [...two, differs("a", 4502)];

  assert.deepEqual(rowOf(listing(two), "a")?.odd, { at: [4500, 4501], after: 3 });
  assert.deepEqual([rowOf(listing(three), "a"), listing(three).info().operators, listing(three).pending([])], [undefined, 1, []]);
  assert.deepEqual(rowOf(listing([...three, differs("b", 4501)]), "a")?.odd.at, [4500, 4502]);
  assert.equal(rowOf(listing(two, { oddAfter: 2 }), "a"), undefined);
});

test("the same block told every day counts once", () => {
  const facts = [...TWO, differs("a", 4500), said("a", TODAY, { disagrees: 4500 }), said("a", BEFORE, { id: "x", disagrees: 4500 })];

  assert.deepEqual([rowOf(listing(facts), "a")?.odd.at, rowOf(listing(facts), "a")?.disagreed], [[4500], 3]);
});

test("a difference told on a day stays the last word of that day, though the day's ordinary report is published after it", () => {
  assert.equal(rowOf(listing([...TWO, differs("a", 4500), said("a", YESTERDAY)]), "a")?.disagrees, 4500);
});
