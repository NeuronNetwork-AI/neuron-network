import test from "node:test";
import assert from "node:assert";
import { randomBytes } from "../bytes.ts";
import { checkReceipt, makeBundle, signLeaf } from "../receipt/index.ts";
import type { KeptReceipt, RegistryEntry, Verdict } from "../receipt/index.ts";
import { ANNA, ANSWERED_AT, BO, CLEO, DAY, answered, entryFor } from "./a-receipt.ts";

test("a receipt both machines signed checks out from public data alone", async () => {
  const { shown, bundle, registry } = await answered({ others: [randomBytes(32), randomBytes(32)] });

  assert.equal(await checkReceipt(shown, bundle, registry), "good");
});

const registries: [string, RegistryEntry[], Verdict][] = [
  ["a machine that was never approved", [entryFor(ANNA), entryFor(CLEO)], "machine-not-approved"],
  ["an entry that ended just as the answer was written", [entryFor(ANNA), entryFor(BO, { until: ANSWERED_AT })], "machine-not-approved"],
  ["an entry that began a second later", [entryFor(ANNA, { from: ANSWERED_AT + 1 }), entryFor(BO)], "machine-not-approved"],
  ["a machine that didn't hold the model", [entryFor(ANNA), entryFor(BO, { models: ["cd".repeat(32)] })], "model-not-held"],
  ["entries that have ended since", [entryFor(ANNA, { until: ANSWERED_AT + 1 }), entryFor(BO, { until: ANSWERED_AT + 1 })], "good"],
  ["a machine proved again the next day", [entryFor(ANNA), entryFor(BO), entryFor(BO, { from: ANSWERED_AT + DAY, models: [] })], "good"],
];

for (const [what, registry, verdict] of registries) {
  test(`with ${what} the check says ${verdict}`, async () => {
    const { shown, bundle } = await answered();

    assert.equal(await checkReceipt(shown, bundle, registry), verdict);
  });
}

const changes: [string, (kept: KeptReceipt) => KeptReceipt][] = [
  ["the question", (kept) => ({ ...kept, receipt: { ...kept.receipt, question: randomBytes(32) } })],
  ["the request", (kept) => ({ ...kept, receipt: { ...kept.receipt, request: randomBytes(32) } })],
  ["the answer", (kept) => ({ ...kept, receipt: { ...kept.receipt, answer: randomBytes(32) } })],
  ["the model", (kept) => ({ ...kept, receipt: { ...kept.receipt, model: "cd".repeat(32) } })],
  ["the time", (kept) => ({ ...kept, receipt: { ...kept.receipt, at: ANSWERED_AT + 1 } })],
  ["one of the machines", (kept) => ({ ...kept, receipt: { ...kept.receipt, machines: [kept.receipt.machines[0], CLEO.machine] } })],
  ["the first signature", (kept) => ({ ...kept, signatures: [randomBytes(64), kept.signatures[1]] })],
  ["the second signature", (kept) => ({ ...kept, signatures: [kept.signatures[0], signLeaf(randomBytes(32), BO.key)] })],
];

for (const [what, change] of changes) {
  test(`a relay that changes ${what} is caught`, async () => {
    const { shown, bundle, registry } = await answered();

    assert.equal(await checkReceipt(change(shown), bundle, [...registry, entryFor(CLEO)]), "wrong-signature");
  });
}

test("one machine can't stand in for two", async () => {
  const { shown, bundle, registry } = await answered();
  const [first] = shown.receipt.machines;
  const twice = { ...shown, receipt: { ...shown.receipt, machines: [first, first] as const } };

  assert.equal(await checkReceipt(twice, bundle, registry), "one-machine-twice");
});

test("a receipt left out of its bundle is caught", async () => {
  const { shown, bundle, registry } = await answered();
  const { root } = await makeBundle([randomBytes(32)]);

  assert.equal(await checkReceipt(shown, { ...bundle, root }, registry), "not-in-bundle");
});

test("a receipt that is in no block yet says so, once its signatures are found good", async () => {
  const { shown, bundle, registry } = await answered();
  const waiting = { ...shown, block: null };

  assert.equal(await checkReceipt(waiting, bundle, registry), "no-block-yet");
  assert.equal(await checkReceipt({ ...waiting, signatures: [randomBytes(64), randomBytes(64)] }, bundle, registry), "wrong-signature");
});

const bundleTimes: [string, number, Verdict][] = [
  ["an hour after the answer", ANSWERED_AT + 3_600, "good"],
  ["more than an hour after the answer", ANSWERED_AT + 3_601, "wrong-time"],
  ["a minute before the answer, as clocks differ", ANSWERED_AT - 60, "good"],
  ["longer before the answer", ANSWERED_AT - 61, "wrong-time"],
];

for (const [when, at, verdict] of bundleTimes) {
  test(`for a bundle ${when} the check says ${verdict}`, async () => {
    const { shown, bundle, registry } = await answered();

    assert.equal(await checkReceipt(shown, { ...bundle, at }, registry), verdict);
  });
}
