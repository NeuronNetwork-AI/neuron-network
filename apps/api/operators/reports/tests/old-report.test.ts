import assert from "node:assert/strict";
import test from "node:test";
import { Keypair } from "@solana/web3.js";
import { isFixedShape, parseOldReport } from "../old-report.ts";
import { HEADING } from "./a-chain.ts";

const MODEL = "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB"; // gitleaks:allow (an address, not a secret)
const BODY = {
  v: 1,
  genesis: "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B",
  key: MODEL,
  slot: 1200,
  blockhash: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
  stateRoot: "ab".repeat(32),
  since: 1797000000,
  from: 1000,
  checked: 200,
  software: "neuron-node 0.1.0",
  at: 1796990400,
};
const messageOf = (changes: object): string => `${HEADING}\n${JSON.stringify({ ...BODY, ...changes })}`;
const read = (changes: object) => parseOldReport(messageOf(changes));
const COUNTS = { mode: "picked", from: 1100, seen: 10, run: 1 };
const picked = (answers: object) => ({ v: 3, answers: { ...COUNTS, ...answers } });
const taking = (models: number) => ({ v: 4, answers: { ...COUNTS, taken: models, recorded: Array.from({ length: models }, (_, seed) => Keypair.fromSeed(Buffer.alloc(32, seed)).publicKey.toBase58()) } });

const READ: [what: string, changes: object][] = [
  ["version 1", {}],
  ["version 2", { v: 2, answers: { checked: true, from: 1100 } }],
  ["version 3", picked({})],
  ["version 4", taking(16)],
  ["eight details", { disagrees: { slot: 1201, details: Array(8).fill("d") } }],
];
for (const [what, changes] of READ) {
  test(`an older report with ${what} is read`, () => {
    assert.equal(read(changes)?.slot, 1200);
  });
}

const DAMAGED: [what: string, changes: object][] = [
  ["the version of today's", { v: 5 }],
  ["a block hash that isn't one", { blockhash: "not a hash" }],
  ["no block hash", { blockhash: undefined }],
  ["blocks that don't add up", { checked: 199 }],
  ["a differing block named in words", { disagrees: { slot: "1100", details: [] } }],
  ["a differing block below zero", { disagrees: { slot: -1, details: [] } }],
  ["nine details", { disagrees: { slot: 1201, details: Array(9).fill("d") } }],
  ["answers under version 1", { answers: COUNTS }],
  ["a negative number of answers seen", picked({ seen: -1, run: -2 })],
  ["a negative number of answers run", picked({ run: -1 })],
  ["part of an answer run", picked({ run: 0.5 })],
  ["a number of answers in words", picked({ seen: "10" })],
  ["more answers than can be counted exactly", picked({ seen: 2 ** 53 })],
  ["answers run again from a negative block", picked({ from: -1 })],
  ["17 models taken as recorded", taking(17)],
];
for (const [what, changes] of DAMAGED) {
  test(`an older report with ${what} is no report`, () => {
    assert.equal(read(changes), null);
  });
}

const paddedTo = (length: number): string => messageOf({ note: "y".repeat(length - messageOf({ note: "" }).length) });
test("a report of 4,096 characters is read, and of one more isn't", () => {
  assert.deepEqual([paddedTo(4096).length, parseOldReport(paddedTo(4096))?.slot, parseOldReport(paddedTo(4097))], [4096, 1200, null]);
});

test("only the fields and the software's name that neuron-node writes are its fixed form", () => {
  const isFixed = (changes: object): boolean => {
    const report = read(changes);
    assert.ok(report);
    return isFixedShape(report);
  };

  assert.deepEqual([isFixed({}), isFixed({ note: "/Users/someone" }), isFixed({ software: "neuron-node 0.1.0 on someones-mac" })], [true, false, false]);
});
