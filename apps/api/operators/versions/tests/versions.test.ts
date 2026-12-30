import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import { address, COLLECTING, dataDirWith, reportsFrom, served } from "../../tests/fixtures/served.ts";
import { networkVersion } from "../network-version.ts";
import { isOlder, versionIn } from "../version.ts";

const [NEW, OLD, SILENT] = [address(), address(), address()];
const machine = (software: unknown) => ({ at: 1_800_000_000, system: "linux", software, checks: [] });
const networkRuns = (software: unknown) => (_req: http.IncomingMessage, res: http.ServerResponse) => res.end(JSON.stringify({ version: 1, software }));

function siteWith(t: TestContext, { machines, software }: { machines: object | string; software: unknown }) {
  const kept = typeof machines === "string" ? machines : { machines, refused: [] };
  const dataDir = dataDirWith(t, { "lane-invited.json": { keys: [NEW, OLD, SILENT], at: 5 }, "lane-card-reports.json": kept });
  const list = [{ key: "a", software: "neuron-node 0.2.0" }, { key: "b", software: "neuron-node 0.10.0" }];
  return { dataDir, given: { lists: { dataDir, first: [], chances: 3 }, reports: reportsFrom({ ...COLLECTING, list: () => list }), answer: networkRuns(software) } };
}

async function shownWith(t: TestContext, given: { machines: object | string; software: unknown }) {
  const { ask, logged } = await served(t, siteWith(t, given).given);
  const { body } = await ask("GET", "/feed/operators/list");
  const said = Object.fromEntries(body.writers.map(({ key, software, old }: { key: string; software: string; old: boolean }) => [key, [software, old]]));
  return { said, checkers: body.list.map(({ old }: { old: boolean }) => old), logged };
}

test("each machine is shown with its version, and one behind the network is marked", async (t) => {
  const { said, checkers } = await shownWith(t, { machines: { [NEW]: machine("0.10.0"), [OLD]: machine("0.9.4") }, software: "neuron-node 0.10.0" });

  assert.deepEqual(said, { [NEW]: ["0.10.0", false], [OLD]: ["0.9.4", true], [SILENT]: [null, false] });
  assert.deepEqual(checkers, [true, false]);
});

test("nothing is marked while the network's own version isn't known", async (t) => {
  for (const software of [undefined, "", "neuron-node soon", 10]) {
    const { said, checkers } = await shownWith(t, { machines: { [OLD]: machine("0.1.0") }, software });

    assert.deepEqual([said[OLD], checkers], [["0.1.0", false], [false, false]]);
  }
});

test("what a machine says is shown only when it is a version", async (t) => {
  const { said } = await shownWith(t, { machines: { [NEW]: machine("<b>0.1.0</b>"), [OLD]: "nothing readable", [SILENT]: machine(1) }, software: "neuron-node 0.10.0" });

  assert.deepEqual(said, { [NEW]: [null, false], [OLD]: [null, false], [SILENT]: [null, false] });
});

test("a file of versions that can't be read is said in the log, and the list still answers", async (t) => {
  const { said, logged } = await shownWith(t, { machines: "{ cut", software: "neuron-node 0.10.0" });

  assert.deepEqual(said[NEW], [null, false]);
  assert.match(logged.join("\n"), /which version each machine runs can't be read/);
});

test("a machine that comes back with a newer version is shown with it", async (t) => {
  const { dataDir, given } = siteWith(t, { machines: { [OLD]: machine("0.9.4") }, software: "neuron-node 0.10.0" });
  const { ask } = await served(t, given);
  const shown = async () => (await ask("GET", "/feed/operators/list")).body.writers.find(({ key }: { key: string }) => key === OLD);
  const before = await shown();

  fs.writeFileSync(path.join(dataDir, "lane-card-reports.json"), JSON.stringify({ machines: { [OLD]: machine("0.10.0") }, refused: [] }));
  const after = await shown();

  assert.deepEqual([before.old, after.software, after.old], [true, "0.10.0", false]);
});

test("the node is asked its version once, and again only 30 seconds after it didn't say", async (t) => {
  let software: string | null = null;
  const { asked, url } = await nodeSaying(t, () => software);
  const clock = { t: 0 };
  const version = networkVersion(() => url, () => clock.t);

  const first = [await version(), await version()];
  software = "neuron-node 0.10.0";
  clock.t = 30_000;
  const later = [await version(), await version()];
  clock.t = 120_000;
  const muchLater = [await version(), await version()];

  assert.deepEqual([first, later, muchLater, asked.length], [[null, null], [null, "0.10.0"], ["0.10.0", "0.10.0"], 2]);
});

async function nodeSaying(t: TestContext, software: () => string | null) {
  const { ask, asked, url } = await served(t, { reports: COLLECTING, answer: (req, res) => networkRuns(software())(req, res) });
  await ask("GET", "/sync");
  asked.length = 0;
  return { asked, url };
}

test("versions are compared number by number", () => {
  assert.deepEqual([["0.9.4", "0.10.0"], ["0.10.0", "0.9.4"], ["0.10.0", "0.10.0"], ["1.0.0", "0.10.9"], ["0.10.0", "0.10.1"]].map(([one = "", other = ""]) => isOlder(one, other)), [true, false, false, false, true]);
  assert.deepEqual(["neuron-node 0.1.0", "0.1.0", "v0.1.0", "0.1", "0.1.0 ", null].map(versionIn), ["0.1.0", "0.1.0", null, null, null, null]);
});
