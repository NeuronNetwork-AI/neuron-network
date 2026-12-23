import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { FirstSignIns } from "../first-sign-ins.ts";
import { scratch } from "./holders-bench.ts";

const setup = (t: TestContext) => {
  const file = path.join(scratch(t), "wallets-seen.txt");
  const said: string[] = [];
  const start = (more?: { most: number }) => new FirstSignIns({ file, log: (m) => said.push(m), ...more });
  return { file, said, start };
};

test("only a wallet's first sign-in counts, however often it signs in", (t) => {
  const { file, start } = setup(t);
  const first = start();
  first.add("wallet", 5);

  first.add("wallet", 9);

  assert.equal(first.of("wallet"), 5);
  assert.equal(fs.readFileSync(file, "utf8"), "wallet 5\n");
});

test("past the most wallets it keeps, the oldest are dropped, before and after a restart, and the file stays short", (t) => {
  const { file, start } = setup(t);
  const first = start({ most: 3 });
  const wallets = Array.from({ length: 8 }, (_, i) => `wallet${i}`);

  for (const [i, wallet] of wallets.entries()) first.add(wallet, 1000 + i);

  const kept = [undefined, undefined, undefined, undefined, undefined, 1005, 1006, 1007];
  assert.deepEqual(wallets.map((w) => first.of(w)), kept);
  assert.deepEqual(wallets.map((w) => start({ most: 3 }).of(w)), kept);
  assert.ok(fs.readFileSync(file, "utf8").trim().split("\n").length <= 6);
});

test("a first sign-in that can't be written down still counts, and the log says so", (t) => {
  const { said } = setup(t);
  const first = new FirstSignIns({ file: path.join(scratch(t), "gone", "seen.txt"), log: (m) => said.push(m) });

  first.add("wallet", 5);

  assert.equal(first.of("wallet"), 5);
  assert.match(said.join("\n"), /^holders: couldn't keep when a wallet first signed in \(ENOENT/);
});

test("a kept line whose time is damaged is left out, so the wallet's next sign-in counts as its first", (t) => {
  const { file, start } = setup(t);
  fs.writeFileSync(file, "early 5\nwallet never\n");
  const first = start();

  first.add("wallet", 9);

  assert.deepEqual([first.of("early"), first.of("wallet")], [5, 9]);
});
