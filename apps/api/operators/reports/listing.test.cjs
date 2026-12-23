"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { CHAIN, MINUTE, operator, setup, twoListed } = require("./operators-bench.cjs");

const OTHER_CHAIN = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

test("an operator that says the same block differs in every report stays listed, as one block", async () => {
  const { a } = await twoListed();

  for (const slot of [4990, 4991, 4992]) await a.report(slot, { differs: 4500 });

  assert.deepEqual(a.row()?.odd, { at: [4500], after: 3 });
});

test("a report that matches our block but says another differs doesn't count towards being listed", async () => {
  const { operators, clock } = setup();
  const newcomer = operator(operators, clock);

  for (const slot of [4980, 4981, 4982]) await newcomer.report(slot, { differs: 4500 });

  assert.equal(newcomer.row(), undefined);
});

test("an operator is listed by a third report exactly 15 minutes after its first, and not a millisecond sooner", async () => {
  const { operators, clock } = setup();
  const [onTime, early] = [operator(operators, clock), operator(operators, clock)];
  for (const [who, last] of [[onTime, 10 * MINUTE], [early, 10 * MINUTE - 1]]) {
    await who.report(4980);
    await who.report(4981, { after: 5 * MINUTE });
    await who.report(4982, { after: last });
  }

  assert.deepEqual([onTime.row()?.reports, early.row()], [3, undefined]);
});

test("an operator that starts again from an earlier block still counts as having run the later ones", async () => {
  const { a, b } = await twoListed();
  await b.report(4100);

  await a.report(4990, { differs: 4500 });

  assert.deepEqual(a.row().verdict, { slot: 4500, kind: "odd", agree: 1 });
});

test("an operator of the chain before doesn't shield one that is wrong on the new chain", async () => {
  const { operators, clock, a } = await twoListed();
  const old = operator(operators, clock);
  operators.reset(OTHER_CHAIN);
  await old.listed({ chain: OTHER_CHAIN });
  await old.report(4990, { chain: OTHER_CHAIN, differs: 4500 });
  operators.reset(CHAIN);

  await a.report(4990, { differs: 4500 });

  assert.deepEqual(a.row().verdict, { slot: 4500, kind: "odd", agree: 1 });
});

test("once the hour's reports are used up, only a listed operator may still say a block differs", async () => {
  const { operators, clock } = setup({ perHour: 4 });
  const [known, newcomer] = [operator(operators, clock), operator(operators, clock)];
  await newcomer.report(4980);
  await known.listed();

  await assert.rejects(newcomer.report(4983, { differs: 4500 }), { code: "hour" });
  await known.report(4983, { differs: 4500 });

  assert.equal(known.row().disagrees, 4500);
});

test("a report made exactly ten minutes ago or two minutes ahead is taken, and one a second further isn't", async () => {
  const { operators, clock } = setup();
  const reporting = (madeAt) => operator(operators, clock).report(4980, { madeAt });

  await reporting(-600);
  await reporting(120);

  await assert.rejects(reporting(-601), { code: "stale" });
  await assert.rejects(reporting(121), { code: "stale" });
});

test("the list has running operators before quiet ones, and stops at the most it may hold", async () => {
  const { operators, clock } = setup({ listMax: 2 });
  const [quiet, second, third] = [operator(operators, clock), operator(operators, clock), operator(operators, clock)];
  await quiet.listed();
  await second.listed();
  await third.listed();
  await second.report(4983);

  const { count, list } = operators.list();

  assert.deepEqual([count, list.map(({ key }) => key)], [3, [second.key, third.key]]);
});
