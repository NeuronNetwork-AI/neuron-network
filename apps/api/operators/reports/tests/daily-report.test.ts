import assert from "node:assert/strict";
import test from "node:test";
import { verifySignature } from "../../../signatures/index.ts";
import { parseDailyReport } from "../daily-report.ts";
import { HEADING } from "./a-chain.ts";

const MODEL = "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB"; // gitleaks:allow (an address, not a secret)
const ROOT = "ab".repeat(32);
const START = `${HEADING}\n{"v":5,"genesis":"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B","key":"${MODEL}","day":"2026-12-28","slot":1200,"blockhash":"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin","stateRoot":"${ROOT}","since":"2026-12-11","from":1000,"checked":200,`; // gitleaks:allow (public addresses)
const END = `,"software":"neuron-node 0.2.0"}`;
const FAULT = { reason: "model-file", model: MODEL };
const ANSWER = { what: "answer", index: 0, conversation: MODEL, requestSlot: 1190, at: 2, recorded: 17, ran: 16 };
const PICKED = { mode: "picked", from: 1100, seen: 81200, run: 4060 };
const read = (changes: object) => parseDailyReport(`${HEADING}\n${JSON.stringify({ ...JSON.parse(`${START}"fault":null${END}`.slice(HEADING.length)), fault: undefined, ...changes })}`);
const differing = (...parts: unknown[]) => read({ disagrees: { slot: 1201, parts } });

test("an ordinary report signed by neuron-node reads here as the same report", () => {
  const message = `${START}"solana":1200,"answers":{"mode":"picked","from":1100,"seen":81200,"run":4060}${END}`;
  const signature = "Wkva+zhKQu0Fbfq4FleS0BNYgDAn8o0c/XztqqMxReFpJDKRlggKAAq8krIrk1W0Mba+6j1oqIxcG6X5GPQZBg==";

  const report = parseDailyReport(message);

  assert.deepEqual([report?.day, report?.since, report?.slot, report?.solana, report?.answers], ["2026-12-28", "2026-12-11", 1200, 1200, PICKED]);
  assert.ok(verifySignature(message, signature, MODEL));
});

test("a fault signed by neuron-node reads here as the same fault", () => {
  const message = `${START}"fault":{"reason":"model-file","model":"${MODEL}"}${END}`;
  const signature = "OIx8ZhOPxdh+wZ6z3YiceJPpfEJ32SmkgwR8NKe1RUMuAQBo+0Qkk/4elIYIsjGXJwX2tVE4zSpps5/YNArcCA==";

  assert.deepEqual(parseDailyReport(message)?.fault, FAULT);
  assert.ok(verifySignature(message, signature, MODEL));
});

test("a difference signed by neuron-node reads here as the same difference", () => {
  const message = `${START}"disagrees":{"slot":1201,"parts":[{"what":"answer","index":0,"conversation":"${MODEL}","requestSlot":1190,"at":2,"recorded":17,"ran":16},{"what":"state-root","recorded":"${"cd".repeat(32)}","ran":"${ROOT}"},{"what":"blockhash"}]}${END}`;
  const signature = "TY3TNLJpsc8vox9/LoZXqmL/SL9N0h0433aRrIpgIwm0qYSM6K1eitqxehCv6cqoZiYiwtA49cPhBewmcmDMCw==";

  assert.deepEqual(parseDailyReport(message)?.disagrees, { slot: 1201, parts: [ANSWER, { what: "state-root", recorded: "cd".repeat(32), ran: ROOT }, { what: "blockhash" }] });
  assert.ok(verifySignature(message, signature, MODEL));
});

const NAMED = { conversation: MODEL, requestSlot: 1190 };
const PARTS = [
  { what: "answer", ...NAMED },
  { what: "not-asked", index: 3, ...NAMED },
  { what: "not-an-answer", ...NAMED },
  { what: "state-root", ran: ROOT },
  { what: "checkpoint", recorded: ROOT, ran: ROOT },
  { what: "transaction", index: 4 },
  ...["blockhash", "parent-blockhash", "time", "work", "unreadable", "order"].map((what) => ({ what })),
];
for (const part of PARTS) {
  test(`a difference in ${part.what} is read, and refused with a word beside it`, () => {
    assert.ok(differing(part));

    assert.equal(differing({ ...part, why: "/Users/someone" }), null);
  });
}

for (const reason of ["model-file", "model-refused", "no-card", "engine"]) {
  test(`a fault may be ${reason}`, () => {
    assert.equal(read({ fault: { ...FAULT, reason } })?.fault?.reason, reason);
  });
}

const DAMAGED: [what: string, changes: object][] = [
  ["a time beside its day", { at: 1797000600 }],
  ["a time for a day", { day: "2026-12-28T09:00:00.000Z" }],
  ["a day that isn't one", { day: "2026-02-30" }],
  ["the second it began", { since: 1797000000 }],
  ["a field of its own", { note: "/Users/someone" }],
  ["software in another form", { software: "neuron-node 0.2.0 on someones-mac" }],
  ["another version", { v: 6 }],
  ["blocks that don't add up", { checked: 199 }],
  ["a start after its block", { from: 1201, checked: -1 }],
  ["more of Solana than it has checked", { solana: 1201 }],
  ["a block hash that isn't one", { blockhash: "not a hash" }],
  ["a key that isn't one", { key: "1111" }],
  ["a fault and a difference", { fault: FAULT, disagrees: { slot: 1201, parts: [ANSWER] } }],
  ["a reason of its own", { fault: { ...FAULT, reason: "/Users/someone" } }],
  ["words beside a fault", { fault: { ...FAULT, why: "/Users/someone" } }],
  ["the block of a fault, which tells the time it began", { fault: { ...FAULT, slot: 1201 } }],
  ["a model that is a path", { fault: { ...FAULT, model: "/Users/someone/model.nllm" } }],
  ["no parts", { disagrees: { slot: 1201, parts: [] } }],
  ["nine parts", { disagrees: { slot: 1201, parts: Array(9).fill(ANSWER) } }],
  ["details in words", { disagrees: { slot: 1201, details: ["/Users/someone"] } }],
  ["a part of its own kind", { disagrees: { slot: 1201, parts: [{ what: "/Users/someone" }] } }],
  ["a word that is text", { disagrees: { slot: 1201, parts: [{ ...ANSWER, ran: "/Users/someone" }] } }],
  ["a state root that is text", { disagrees: { slot: 1201, parts: [{ what: "state-root", ran: "/Users/someone" }] } }],
  ["words beside its count of answers", { answers: { ...PICKED, why: "/Users/someone" } }],
  ["more answers run than seen", { answers: { ...PICKED, run: 81201 } }],
];
for (const [what, changes] of DAMAGED) {
  test(`a report with ${what} is no report`, () => {
    assert.ok(read({}));

    assert.equal(read(changes), null);
  });
}

test("a block that differs may be below the one reported, which is all a restarted node still holds", () => {
  assert.equal(read({ disagrees: { slot: 1100, parts: [ANSWER] } })?.disagrees?.slot, 1100);
});

test("a message that says more than what is read from it is no report", () => {
  const signed = `${START.slice(0, -1)}${END}`;
  const hiding = signed.replace("{", '{"software":"/Users/someone",');
  assert.equal(JSON.parse(hiding.slice(HEADING.length)).software, "neuron-node 0.2.0");

  assert.equal(parseDailyReport(signed)?.slot, 1200);
  assert.deepEqual([hiding, `${signed} `, signed.replace("{", "{ ")].map(parseDailyReport), [null, null, null]);
});

test("eight parts are read", () => {
  assert.ok(differing(...Array(8).fill(ANSWER)));
});

test("a report counts its answers in either form, or not at all on a chain without them", () => {
  assert.deepEqual(read({ answers: PICKED })?.answers, PICKED);
  assert.deepEqual(read({ answers: { ...PICKED, taken: 2 } })?.answers, { ...PICKED, taken: 2 });
  assert.ok(read({}));
});
