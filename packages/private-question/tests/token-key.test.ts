import assert from "node:assert/strict";
import test from "node:test";
import { Purse } from "../ask/index.ts";
import type { Bytes } from "../bytes.ts";
import { toBase64 } from "../bytes.ts";
import type { Service } from "../registry/index.ts";
import { TokenKeys } from "../registry/index.ts";
import { refusedAs } from "./a-question.ts";
import { accountsFor, aTokenKey, failing, NOW, StandInService } from "./a-registry.ts";

const FIVE_MINUTES = 300;
const keyOf = (number: number): Bytes => new Uint8Array(32).fill(number);
const showing = (name: string, ...accounts: Bytes[]) => new StandInService(name, new Map([...accountsFor(2), ...accounts.map((account, at): [string, Bytes] => [`key-${at}`, account])]));
const confirm = (key: number, services: readonly Service[], now = NOW) => new TokenKeys(services, "list").confirm(keyOf(key), now);
const both = (...accounts: Bytes[]) => [showing("one", ...accounts), showing("two", ...accounts)];
const refused = refusedAs("another-token-key");

test("the one key posted for everyone is accepted, and any other is refused", async () => {
  await confirm(1, both(aTokenKey(keyOf(1))));

  await assert.rejects(confirm(2, both(aTokenKey(keyOf(1)))), refused);
  await assert.rejects(confirm(1, both()), refused);
});

test("a key that only one service shows is refused", async () => {
  const [honest, liar] = [showing("honest", aTokenKey(keyOf(1))), showing("liar", aTokenKey(keyOf(1)), aTokenKey(keyOf(2)))];

  await confirm(1, [honest, liar]);
  await assert.rejects(confirm(2, [honest, liar]), refused);
});

test("two keys posted for the same time are both refused, because each could be for one person", async () => {
  const services = both(aTokenKey(keyOf(1)), aTokenKey(keyOf(2)));

  await assert.rejects(confirm(1, services), refused);
  await assert.rejects(confirm(2, services), refused);
});

test("a key counts only in its own time, give or take five minutes between clocks, and not once it was ended", async () => {
  const next = aTokenKey(keyOf(2), { from: NOW + 100, until: NOW + 9_000 });
  const services = both(aTokenKey(keyOf(1)), next);

  await confirm(1, services, NOW + 100 + FIVE_MINUTES - 1);
  await confirm(2, services, NOW + 100 - FIVE_MINUTES);
  await assert.rejects(confirm(1, services, NOW + 100 + FIVE_MINUTES), refused);
  await assert.rejects(confirm(2, services, NOW + 100 - FIVE_MINUTES - 1), refused);
  await assert.rejects(confirm(1, both(aTokenKey(keyOf(1), { ended: 1 }))), refused);
});

test("one of three services can be down or lie, and with fewer than two nothing is confirmed", async () => {
  await confirm(1, [failing("down"), ...both(aTokenKey(keyOf(1)))]);
  await confirm(1, [showing("liar", aTokenKey(keyOf(3))), ...both(aTokenKey(keyOf(1)))]);

  await assert.rejects(confirm(1, [failing("down"), showing("one", aTokenKey(keyOf(1)))]), refusedAs("too-few-services"));
  assert.throws(() => new TokenKeys([showing("same"), showing("same")], "list"), refusedAs("too-few-services"));
});

test("an account of another length is passed over", async () => {
  const longer = new Uint8Array([...aTokenKey(keyOf(1)), 0]);

  await assert.rejects(confirm(1, both(longer)), refused);
});

test("a site that shows one person a key of their own is asked for no tokens", async () => {
  const asked: string[] = [];
  const site = async ({ name }: { name: string }) => {
    asked.push(name);
    return { key: toBase64(keyOf(9)) };
  };
  const purse = new Purse(site, (key) => new TokenKeys(both(aTokenKey(keyOf(1))), "list").confirm(key, NOW));

  await assert.rejects(purse.take(1, new AbortController().signal), refused);
  assert.deepEqual(asked, ["till"]);
});
