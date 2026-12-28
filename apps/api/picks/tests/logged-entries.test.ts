import test from "node:test";
import assert from "node:assert/strict";
import { openPicks } from "../index.ts";
import type { LoggedSheet } from "../index.ts";

const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
const SHEET = {
  type: "picks",
  at: "2026-12-06T12:00:00.000Z",
  wallet: "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB",
  chain: CHAIN,
  signature: "signature",
  lines: [{ n: 1, entry: "one", pick: "good" }, { n: 2, entry: "two", pick: "not sure" }],
};

const countsFrom = (entries: unknown[]) =>
  openPicks({
    log: { add: () => true, info: () => ({ bytes: 0, head: null }) },
    logged: (add) => (entries as LoggedSheet[]).forEach(add),
    story: () => {},
    cast: [],
    chain: CHAIN,
    saved: null,
    onTaken: () => {},
  }).info();

const PASSED_OVER = [
  ["of another kind", { ...SHEET, type: "note" }],
  ["with no lines", { ...SHEET, lines: undefined }],
];

for (const [what, entry] of PASSED_OVER) {
  test(`a log entry ${what} is passed over when the server starts, and the sheets around it count`, () => {
    assert.deepEqual(countsFrom([SHEET, entry, { ...SHEET, signature: "another" }]), { size: 10, sheets: 2, picks: 2, wallets: 1 });
  });
}
