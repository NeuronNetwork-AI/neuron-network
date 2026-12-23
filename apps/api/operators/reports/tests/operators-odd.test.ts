import test from "node:test";
import assert from "node:assert/strict";
import type { LoggedReport, Verdict } from "../operators.ts";
import { failsUntilFixed } from "../../../../../tests/shared/fails-until-fixed.ts";
import { operator, setup, twoListed } from "./operators-bench.ts";

test("by default an operator stays listed after two blocks as the odd one out and is off after the third", async () => {
  const { a } = await twoListed();
  await a.report(4990, { differs: 4500 });
  await a.report(4991, { differs: 4501 });
  assert.deepEqual(a.row()?.odd, { at: [4500, 4501], after: 3 });

  await a.report(4992, { differs: 4502 });

  assert.equal(a.row(), undefined);
});

test("an operator not yet listed that says the same block differs doesn't shield a listed one", async () => {
  const { operators, clock, a } = await twoListed();
  const newcomer = operator(operators, clock);
  await newcomer.report(4990, { differs: 4500 });

  await a.report(4990, { differs: 4500 });

  assert.deepEqual(a.row()?.verdict, { slot: 4500, kind: "odd", agree: 1 });
});

test("an operator not yet listed that ran the block doesn't count against a listed one", async () => {
  const { operators, clock } = setup();
  const [a, newcomer] = [operator(operators, clock), operator(operators, clock)];
  await a.listed();
  await newcomer.report(4990);

  await a.report(4990, { differs: 4500 });

  assert.deepEqual(a.row()?.verdict, { slot: 4500, kind: "alone" });
});

test("a second operator saying another block differs doesn't shield the first", async () => {
  const { a, b } = await twoListed();
  await a.report(4990, { differs: 4500 });

  await b.report(4990, { differs: 4501 });

  assert.deepEqual(a.row()?.verdict, { slot: 4500, kind: "odd", agree: 1 });
});

const EDGES: [what: string, differs: number, verdict: Verdict][] = [
  ["the block another started from, which it never ran", 4000, { slot: 4000, kind: "alone" }],
  ["the first block another ran", 4001, { slot: 4001, kind: "odd", agree: 1 }],
  ["the last block another ran", 4982, { slot: 4982, kind: "odd", agree: 1 }],
  ["the block after the last one another ran", 4983, { slot: 4983, kind: "alone" }],
];
for (const [what, differs, verdict] of EDGES) {
  test(`a block that differs at ${what} is weighed as ${verdict.kind}`, async () => {
    const { a } = await twoListed();

    await a.report(4990, { differs });

    assert.deepEqual(a.row()?.verdict, verdict);
  });
}

test("an operator taken off the list is still off after the log is read again", async () => {
  const log: LoggedReport[] = [];
  const { make, a, b } = await twoListed(log);
  for (const slot of [4500, 4501, 4502]) await a.report(4990 + (slot - 4500), { differs: slot });

  const restarted = make();
  for (const entry of log) restarted.addLogged(entry);

  assert.equal(b.row(restarted)?.reports, 3);
  assert.equal(a.row(restarted), undefined);
});

test("an operator taken off the list comes back when another says one of those blocks differs too", async () => {
  const { a, b } = await twoListed();
  for (const slot of [4500, 4501, 4502]) await a.report(4990 + (slot - 4500), { differs: slot });
  assert.equal(a.row(), undefined);

  await b.report(4993, { differs: 4501 });

  assert.deepEqual(a.row()?.odd.at, [4500, 4502]);
});

test("a block between two runs of one key, which it never ran, doesn't count as one it got", failsUntilFixed("a block skipped between two runs of one key counts as run", async () => {
  const { operators, clock } = setup();
  const [a, returning] = [operator(operators, clock), operator(operators, clock)];
  await a.listed({ from: 2500 });
  for (const slot of [2000, 2001, 2002]) await returning.report(slot, { from: 1000 });
  await returning.report(4990, { from: 4000 });

  await a.report(4995, { from: 2500, differs: 3000 });

  const row = a.row();
  if (!row) throw new Error("the operator isn't listed");
  assert.deepEqual(row.verdict, { slot: 3000, kind: "alone" });
}));
