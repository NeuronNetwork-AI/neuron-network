import test from "node:test";
import assert from "node:assert/strict";
import { HEADING, parseReport } from "../report.ts";

const BODY = {
  v: 1,
  genesis: "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B",
  key: "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB",
  slot: 1200,
  blockhash: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
  stateRoot: "ab".repeat(32),
  since: 1797000000,
  from: 1000,
  checked: 200,
  software: "neuron-node 0.1.0",
  at: 1796990400,
};
const read = (changes: Record<string, unknown>) => parseReport(`${HEADING}\n${JSON.stringify({ ...BODY, ...changes })}`);

const DAMAGED: [what: string, changes: Record<string, unknown>][] = [
  ["a block hash that isn't one", { blockhash: "not a hash" }],
  ["no block hash", { blockhash: undefined }],
  ["a differing block named in words", { disagrees: { slot: "1100", details: [] } }],
  ["a differing block below zero", { disagrees: { slot: -1, details: [] } }],
];
for (const [what, changes] of DAMAGED) {
  test(`a report with ${what} is no report`, () => {
    assert.equal(read({ disagrees: { slot: 1100, details: [] } })?.slot, 1200);

    assert.equal(read(changes), null);
  });
}

test("a message that says more than what is read from it is no report", () => {
  const signed = `${HEADING}\n${JSON.stringify(BODY)}`;
  const hiding = signed.replace("{", '{"software":"/Users/someone",');
  assert.equal(JSON.parse(hiding.slice(HEADING.length)).software, "neuron-node 0.1.0");

  assert.equal(parseReport(signed)?.slot, 1200);
  assert.deepEqual([hiding, `${signed} `, signed.replace("{", "{ ")].map(parseReport), [null, null, null]);
});
