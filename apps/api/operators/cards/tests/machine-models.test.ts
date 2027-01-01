import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { address, COLLECTING, dataDirWith, served } from "../../tests/fixtures/served.ts";

const FILE = "lane-card-reports.json";
const [BOTH, ONE, NONE, SILENT] = [address(), address(), address(), address()];
const [SMALL, LARGE] = ["ModelSmall1111", "ModelLarge1111"];
const RTX = { name: "RTX 3060", driver: "570.1" };

const check = (model: string, found: string) => ({ model, cards: [RTX], copies: 1, found });
const machine = (...checks: object[]) => ({ at: 1_800_000_000, system: "linux", software: "0.2.0", checks });

async function modelsShown(t: TestContext, kept: unknown) {
  const files = { "lane-invited.json": { keys: [BOTH, ONE, NONE, SILENT], at: 5 }, [FILE]: kept };
  const dataDir = dataDirWith(t, files);
  const { ask, logged } = await served(t, { reports: COLLECTING, lists: { dataDir, first: [], chances: 3 } });
  const shown = async () => {
    const { body } = await ask("GET", "/feed/operators/list");
    return Object.fromEntries(body.writers.map(({ key, models }: { key: string; models: string[] }) => [key, models]));
  };
  return { dataDir, logged, shown };
}

test("each machine that writes shows the models its cards last passed their check with", async (t) => {
  const machines = {
    [BOTH]: machine(check(SMALL, "passed"), check(LARGE, "passed"), check(LARGE, "differs")),
    [ONE]: machine(check(SMALL, "tooSlow"), check(LARGE, "passed")),
    [NONE]: machine(check(SMALL, "stopped")),
  };
  const { shown } = await modelsShown(t, { machines, refused: [] });

  assert.deepEqual(await shown(), { [BOTH]: [LARGE, SMALL], [ONE]: [LARGE], [NONE]: [], [SILENT]: [] });
});

test("a machine's models follow its newest report", async (t) => {
  const { dataDir, shown } = await modelsShown(t, { machines: { [ONE]: machine(check(SMALL, "passed")) }, refused: [] });
  assert.deepEqual((await shown())[ONE], [SMALL]);

  fs.writeFileSync(path.join(dataDir, FILE), JSON.stringify({ machines: { [ONE]: machine(check(LARGE, "passed"), check(SMALL, "differs")) }, refused: [] }));

  assert.deepEqual((await shown())[ONE], [LARGE]);
});

test("a file that can't be read shows no models and says so in the log, and the list still answers", async (t) => {
  const { dataDir, logged, shown } = await modelsShown(t, { machines: { [ONE]: machine(check(SMALL, "passed")) }, refused: [] });
  fs.writeFileSync(path.join(dataDir, FILE), "not json at all");

  assert.deepEqual(await shown(), { [BOTH]: [], [ONE]: [], [NONE]: [], [SILENT]: [] });
  assert.ok(logged.some((line: string) => line.includes("which models each machine writes with can't be read")), logged.join("\n"));
});
