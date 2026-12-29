import test from "node:test";
import assert from "node:assert/strict";
import { verifySignature } from "../../../signatures/index.ts";
import type { LoggedReport } from "../operators.ts";
import { HEADING, parseReport } from "../report.ts";
import { MINUTE, operator, setup, twoListed } from "./operators-bench.ts";

const MODEL = "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB"; // gitleaks:allow (an address, not a secret)
const ROOT = "ab".repeat(32);
const START = `${HEADING}\n{"v":5,"genesis":"2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B","key":"${MODEL}","slot":1200,"blockhash":"9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin","stateRoot":"${ROOT}","since":1797000000,"from":1000,"checked":200,`; // gitleaks:allow (public addresses)
const END = `,"software":"neuron-node 0.2.0","at":1797000600}`;
const FAULT = { reason: "model-file", model: MODEL, slot: 1201 };
const ANSWER = { what: "answer", index: 0, conversation: MODEL, requestSlot: 1190, at: 2, recorded: 17, ran: 16 };
const read = (changes: object) => parseReport(`${HEADING}\n${JSON.stringify({ ...JSON.parse(`${START}"fault":null${END}`.slice(HEADING.length)), fault: undefined, ...changes })}`);
const differing = (...parts: unknown[]) => read({ disagrees: { slot: 1201, parts } });

test("a fault signed by neuron-node reads here as the same fault", () => {
  const message = `${START}"fault":{"reason":"model-file","model":"${MODEL}","slot":1201}${END}`;
  const signature = "On/0hoJO4BHxxd41T2Rv/A/Bc1lV3yZtv0eyiUeONMkAiGYyMCSN39JGotDd+l+iDUKb+ttPWApjqjPj+BMSCw==";

  assert.deepEqual(parseReport(message)?.fault, FAULT);
  assert.ok(verifySignature(message, signature, MODEL));
});

test("a difference signed by neuron-node reads here as the same difference", () => {
  const message = `${START}"disagrees":{"slot":1201,"parts":[{"what":"answer","index":0,"conversation":"${MODEL}","requestSlot":1190,"at":2,"recorded":17,"ran":16},{"what":"state-root","recorded":"${"cd".repeat(32)}","ran":"${ROOT}"},{"what":"blockhash"}]}${END}`;
  const signature = "1r1uGuqorAvjwkOdTPfjjrrPpsBQsyOMEoUYfXVnRjIxFjh5cCJrT1up3IjX+LSivzBf9TR9+bKzYb7M/eH+Cw==";

  assert.deepEqual(parseReport(message)?.disagrees, { slot: 1201, parts: [ANSWER, { what: "state-root", recorded: "cd".repeat(32), ran: ROOT }, { what: "blockhash" }] });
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

const DAMAGED: [what: string, report: object][] = [
  ["neither a fault nor a difference", {}],
  ["a fault and a difference", { fault: FAULT, disagrees: { slot: 1201, parts: [ANSWER] } }],
  ["a reason of its own", { fault: { ...FAULT, reason: "/Users/someone" } }],
  ["words beside a fault", { fault: { ...FAULT, why: "/Users/someone" } }],
  ["a model that is a path", { fault: { ...FAULT, model: "/Users/someone/model.nllm" } }],
  ["a fault at no block", { fault: { reason: "engine", model: MODEL } }],
  ["no parts", { disagrees: { slot: 1201, parts: [] } }],
  ["nine parts", { disagrees: { slot: 1201, parts: Array(9).fill(ANSWER) } }],
  ["details in words", { disagrees: { slot: 1201, details: ["/Users/someone"] } }],
  ["words beside its parts", { disagrees: { slot: 1201, parts: [ANSWER], details: ["/Users/someone"] } }],
  ["a part of its own kind", { disagrees: { slot: 1201, parts: [{ what: "/Users/someone" }] } }],
  ["a word that is text", { disagrees: { slot: 1201, parts: [{ ...ANSWER, ran: "/Users/someone" }] } }],
  ["a recorded state root that is text", { disagrees: { slot: 1201, parts: [{ what: "state-root", recorded: "/Users/someone", ran: ROOT }] } }],
  ["a checkpoint that is text", { disagrees: { slot: 1201, parts: [{ what: "checkpoint", recorded: "/Users/someone", ran: ROOT }] } }],
  ["a fault under an older version", { v: 1, fault: FAULT }],
  ["a state root that is text", { disagrees: { slot: 1201, parts: [{ what: "state-root", ran: "/Users/someone" }] } }],
];
for (const [what, changes] of DAMAGED) {
  test(`a report with ${what} is no report`, () => {
    assert.equal(read(changes), null);
  });
}

test("eight parts are read", () => {
  assert.ok(differing(...Array(8).fill(ANSWER)));
});

const COUNTED = { mode: "all", from: 1100, seen: 7, run: 7 };
test("a fault comes with the count of answers in either form, or none on a chain without them", () => {
  assert.deepEqual(read({ fault: FAULT, answers: COUNTED })?.answers, COUNTED);
  assert.deepEqual(read({ fault: FAULT, answers: { ...COUNTED, taken: 2 } })?.answers, { ...COUNTED, taken: 2 });
  assert.equal(read({ fault: FAULT, answers: { ...COUNTED, why: "/Users/someone" } }), null);
  assert.ok(read({ fault: FAULT }));
});

const REFUSED: [what: string, extra: object, code: string][] = [
  ["a field of its own", { note: "/Users/someone" }, "report"],
  ["software in another form", { software: "neuron-node 0.2.0 on someones-mac" }, "report"],
  ["details in words, from an older neuron-node", { disagrees: { slot: 4991, details: ["/Users/someone"] } }, "old"],
];
for (const [what, extra, code] of REFUSED) {
  test(`a new report with ${what} is turned down and not kept`, async () => {
    const { operators, clock } = setup();
    const log: LoggedReport[] = [];

    await assert.rejects(operator(operators, clock, log).report(4990, { extra }), { code });

    assert.deepEqual([log, operators.byKey.size], [[], 0]);
  });
}

test("a report already in the log that says why in words still counts as one that differs", () => {
  const { operators } = setup();
  const message = `${START.replace('"v":5', '"v":1')}"disagrees":{"slot":1201,"details":["state_root: recorded aa"]}${END}`;

  operators.addLogged({ type: "report", at: "2026-12-11T12:00:00.000Z", agrees: true, message, signature: "s" });

  assert.equal(operators.byKey.get(MODEL)?.disagrees, 1201);
});

const faultAt = (slot: number) => ({ extra: { v: 5, fault: { ...FAULT, slot } } });

test("a listed machine that can't check shows why, and nothing is held against it", async () => {
  const log: LoggedReport[] = [];
  const { a, make } = await twoListed(log);
  await a.report(4990, faultAt(4991));

  const restarted = make();
  for (const entry of log) restarted.addLogged(entry);

  const row = a.row(restarted);
  assert.deepEqual(row?.fault, { ...FAULT, slot: 4991 });
  assert.deepEqual([row?.disagrees, row?.disagreed, row?.verdict, row?.odd.at], [null, 0, null, []]);
});

test("a fault is told at once, a second time only after the usual wait, and is gone once the machine checks again", async () => {
  const { a } = await twoListed();

  await a.report(4983, { after: 11 * MINUTE });
  await a.report(4984, { after: MINUTE, ...faultAt(4985) });
  await assert.rejects(a.report(4984, { after: MINUTE, ...faultAt(4985) }), { code: "soon" });
  await a.report(4990);

  assert.equal(a.row()?.fault, null);
});

test("a report of a fault doesn't count towards being listed", async () => {
  const { operators, clock } = setup();
  const a = operator(operators, clock);
  await a.report(4980);
  await a.report(4981);

  await a.report(4982, faultAt(4983));
  assert.equal(a.row(), undefined);
  await a.report(4983);

  assert.equal(a.row()?.reports, 4);
});
