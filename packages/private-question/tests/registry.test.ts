import test from "node:test";
import assert from "node:assert";
import type { Service } from "../registry/index.ts";
import { Registry } from "../registry/index.ts";
import { refusedAs } from "./a-question.ts";
import type { Accounts } from "./a-registry.ts";
import { MODEL, NOW, StandInService, accountsFor, anAccount, failing, nameOf, resealed } from "./a-registry.ts";

const PROGRAM = "Sea1edMachines1111111111111111111111111111";
const machinesFrom = async (...services: Service[]) => (await new Registry(services, PROGRAM).read()).map(({ machine }) => machine).sort();
const names = (count: number) => Array.from({ length: count }, (_, at) => nameOf(at));
const without = (accounts: Accounts, count: number): Accounts => new Map([...accounts].slice(count));
const changedAt = (accounts: Accounts, count: number): Accounts => new Map([...accounts].map(([address, account], at) => [address, at < count ? anAccount({ machine: at, key: new Uint8Array(1_216).fill(66) }) : account]));

test("an entry that two services show alike is read whole", async () => {
  const account = anAccount({ machine: 5, provider: 3, dataCenter: 700, models: [MODEL, "ef".repeat(32)] });
  const services = ["one", "two"].map((name) => new StandInService(name, new Map([["address", account]])));

  assert.deepStrictEqual(await new Registry(services, PROGRAM).read(), [
    {
      machine: `05000000${"09".repeat(28)}`,
      key: new Uint8Array(1_216).fill(7),
      measurement: "cd".repeat(32),
      from: NOW - 100,
      until: NOW + 100,
      provider: 3,
      dataCenter: 700,
      hasEnded: false,
      models: ["ab".repeat(32), "ef".repeat(32)],
    },
  ]);
});

test("one service that swaps a machine's key can't get it used", async () => {
  const honest = accountsFor(10);
  const read = await machinesFrom(new StandInService("liar", changedAt(honest, 1)), new StandInService("honest", honest));

  assert.deepStrictEqual(read, names(10).slice(1));
});

test("one service that swaps or hides many machines, to steer who is asked, stops everything", async () => {
  const honest = new StandInService("honest", accountsFor(10));

  await assert.rejects(machinesFrom(new StandInService("liar", changedAt(accountsFor(10), 2)), honest), refusedAs("services-disagree"));
  await assert.rejects(machinesFrom(new StandInService("liar", without(accountsFor(10), 2)), honest), refusedAs("services-disagree"));
  await assert.rejects(machinesFrom(honest, new StandInService("liar", new Map())), refusedAs("services-disagree"));
});

test("a few entries that changed between the two replies are left out, up to one in twenty", async () => {
  const honest = new StandInService("honest", accountsFor(100));

  assert.strictEqual((await machinesFrom(honest, new StandInService("behind", changedAt(accountsFor(100), 5)))).length, 95);
  await assert.rejects(machinesFrom(honest, new StandInService("behind", changedAt(accountsFor(100), 6))), refusedAs("services-disagree"));
});

test("with three services, one that lies or is down stops nobody", async () => {
  const honest = () => [new StandInService("a", accountsFor(10)), new StandInService("b", accountsFor(10))] as const;

  assert.deepStrictEqual(await machinesFrom(new StandInService("liar", changedAt(accountsFor(10), 9)), ...honest()), names(10));
  assert.deepStrictEqual(await machinesFrom(failing("down"), ...honest()), names(10));
});

test("one service alone is never enough", async () => {
  const [one, again] = [new StandInService("one", accountsFor(10)), new StandInService("one", accountsFor(10))];

  assert.throws(() => new Registry([one], PROGRAM), refusedAs("too-few-services"));
  assert.throws(() => new Registry([one, again], PROGRAM), refusedAs("too-few-services"));
  await assert.rejects(machinesFrom(one, failing("down")), refusedAs("too-few-services"));
});

test("an entry's contents may come from any service, and one that was changed is fetched from the next", async () => {
  const [liar, honest] = [new StandInService("liar", accountsFor(10)), new StandInService("honest", accountsFor(10))];
  liar.given = changedAt(accountsFor(10), 4);
  assert.deepStrictEqual(await machinesFrom(liar, honest), names(10));

  honest.given = changedAt(accountsFor(10), 4);
  await assert.rejects(machinesFrom(liar, honest), refusedAs("services-disagree"));
});

test("a machine's key swapped under its old fingerprint is noticed", async () => {
  const [liar, honest] = [new StandInService("liar", accountsFor(10)), new StandInService("honest", accountsFor(10))];
  liar.given = new Map([...accountsFor(10)].map(([address, account]) => [address, account.with(72, 66)]));
  const read = await new Registry([liar, honest], PROGRAM).read();

  assert.deepStrictEqual([read.length, [...new Set(read.map(({ key }) => key[0]))]], [10, [7]]);
});

test("an entry that was ended is read as ended", async () => {
  const listed: Accounts = new Map([["address", anAccount({ machine: 1, ended: 1 })]]);
  const read = await new Registry([new StandInService("one", listed), new StandInService("two", listed)], PROGRAM).read();

  assert.deepStrictEqual(read.map(({ hasEnded }) => hasEnded), [true]);
});

test("only what changed is fetched again, and an entry that is gone is dropped", async () => {
  const [one, two] = [new StandInService("one", accountsFor(250)), new StandInService("two", accountsFor(250))];
  const registry = new Registry([one, two], PROGRAM);
  assert.strictEqual((await registry.read()).length, 250);
  const callsAtFirst = one.asked.filter(({ method }) => method === "getMultipleAccounts").map(({ params }) => (params[0] as string[]).length);
  [one, two].forEach((service) => {
    service.listed = service.given = without(changedAt(accountsFor(250), 3), 1);
    service.asked.length = 0;
  });
  const second = await registry.read();

  assert.deepStrictEqual(callsAtFirst, [100, 100, 50]);
  assert.deepStrictEqual([...one.asked, ...two.asked].flatMap(({ method, params }) => (method === "getMultipleAccounts" ? [params[0]] : [])), [["address-1", "address-2"]]);
  assert.deepStrictEqual([second.length, second.some(({ machine }) => machine === nameOf(0))], [249, false]);
});

test("the services are asked for every machine there is, and never for a model", async () => {
  const [one, two] = [new StandInService("one", accountsFor(3)), new StandInService("two", accountsFor(3))];
  await machinesFrom(one, two);

  const everyone = { method: "getProgramAccounts", params: [PROGRAM, { commitment: "finalized", encoding: "base64", dataSlice: { offset: 8, length: 32 }, filters: [{ memcmp: { offset: 0, bytes: "VN49EWUHupI=", encoding: "base64" } }] }] };
  assert.deepStrictEqual(two.asked, [everyone]);
  assert.deepStrictEqual(one.asked, [everyone, { method: "getMultipleAccounts", params: [["address-0", "address-1", "address-2"], { commitment: "finalized", encoding: "base64" }] }]);
});

test("an entry in a shape this version doesn't know is left out, and the others still count", async () => {
  const cutShort = anAccount({ machine: 77 }).slice(0, -32);
  const withoutItsEnd = anAccount({ machine: 78, models: [MODEL, MODEL] }).with(1_341, 1);
  const listed: Accounts = new Map([...accountsFor(8), ["cut short", resealed(cutShort)], ["too long", resealed(withoutItsEnd)]]);

  assert.deepStrictEqual(await machinesFrom(new StandInService("one", listed), new StandInService("two", listed)), names(8));
});
