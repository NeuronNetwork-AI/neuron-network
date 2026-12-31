import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { dataDirWith, served } from "../../tests/fixtures/served.ts";

const FILE = "lane-card-reports.json";
const [SMALL, LARGE] = ["ModelSmall1111", "ModelLarge1111"];
const M5 = { name: "Apple M5", driver: "macOS 26.5.2" };
const RTX = { name: "RTX 3060", driver: "570.1" };

const check = (card: object, found: string, model = SMALL) => ({ model, cards: [card], copies: 1, found });
const machine = (system: string, ...checks: object[]) => ({ at: 1_800_000_000, system, software: "0.2.0", checks });

async function askingWith(t: Parameters<typeof served>[0], kept: Record<string, unknown>) {
  const dataDir = dataDirWith(t, kept);
  const { ask, logged } = await served(t, { lists: { dataDir, first: [], chances: 3 } });
  return { dataDir, logged, cards: () => ask("GET", "/feed/operators/cards") };
}

test("each card and driver is listed once for each model, with how many machines it passed and failed on", async (t) => {
  const { cards } = await askingWith(t, {
    [FILE]: {
      machines: {
        a: machine("macos", check(M5, "passed"), check(M5, "passed", LARGE)),
        b: machine("macos", check(M5, "passed")),
        c: machine("linux", check(RTX, "differs")),
        d: machine("linux", check(RTX, "tooSlow")),
      },
      refused: [{ system: "linux", cards: [RTX] }],
    },
  });

  const { status, body } = await cards();

  const row = (system: string, card: object, model: string, passed: number, failed: number, refused: boolean) => ({ system, cards: [card], model, passed, failed, refused });
  assert.equal(status, 200);
  assert.deepEqual(body.cards, [row("macos", M5, SMALL, 2, 0, false), row("macos", M5, LARGE, 1, 0, false), row("linux", RTX, SMALL, 0, 2, true)]);
});

test("no machine's address is in the answer", async (t) => {
  const { cards } = await askingWith(t, { [FILE]: { machines: { MachineAddress1: machine("linux", check(RTX, "passed")) }, refused: [] } });

  assert.ok(!(await cards()).text.includes("MachineAddress1"));
});

test("a machine with two such cards counts once, as failed when one of them did", async (t) => {
  const { cards } = await askingWith(t, { [FILE]: { machines: { a: machine("linux", check(RTX, "differs"), check(RTX, "passed")) }, refused: [] } });

  const [{ passed, failed }] = (await cards()).body.cards;

  assert.deepEqual([passed, failed], [0, 1]);
});

test("nothing is listed before a machine has said, and a new report shows with the next call", async (t) => {
  const { dataDir, cards } = await askingWith(t, {});
  assert.deepEqual((await cards()).body, { cards: [] });

  fs.writeFileSync(path.join(dataDir, FILE), JSON.stringify({ machines: { a: machine("linux", check(RTX, "passed")) }, refused: [] }));

  assert.equal((await cards()).body.cards.length, 1);
});

test("one machine's unreadable report leaves the others listed", async (t) => {
  const { cards } = await askingWith(t, { [FILE]: { machines: { a: { at: 1 }, b: machine("linux", check(RTX, "passed")) }, refused: [] } });

  assert.equal((await cards()).body.cards.length, 1);
});

test("a damaged file is an error here, not an empty list", async (t) => {
  const { cards } = await askingWith(t, { [FILE]: "{ not json" });

  assert.equal((await cards()).status, 500);
});
