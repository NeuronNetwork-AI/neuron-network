import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import type { OldPathImage } from "./old-path-image.ts";
import { oldPathImage } from "./old-path-image.ts";

const NO_SERVER_YET = /SETTLEMENT_RPC_URL needs --keep-chain/;
const NO_CHAIN = { SETTLEMENT_RPC_URL: "http://127.0.0.1:9" };

let image: OldPathImage;
test.before(async () => (image = await oldPathImage()));
test.after(() => image?.remove());

const STARTS: [script: string, args: () => string[], code: number, says: RegExp][] = [
  ["llm/terminal.cjs", () => [], 1, NO_SERVER_YET],
  ["apps/api/server.cjs", () => [], 1, NO_SERVER_YET],
  ["llm/asks-backup.cjs", () => ["--url", image.url], 0, /the server has no log of questions yet/],
  ["llm/picks-backup.cjs", () => ["--url", image.url], 0, /the server has no log of picks yet/],
  ["llm/profiles-backup.cjs", () => ["--url", image.url], 0, /the server has no log of profiles yet/],
  ["llm/story-backup.cjs", () => ["--url", image.url], 0, /the server has no record of the story yet/],
  ["llm/pages-check.cjs", () => [], 1, /usage: node apps\/api\/scripts\/pages-check\.ts/],
  ["llm/close.cjs", () => [], 1, /usage: node packages\/model\/scripts\/close\.ts/],
  ["llm/live.cjs", () => ["--model", "nowhere"], 1, /unknown model nowhere/],
  ["llm/replay.cjs", () => ["--cluster", "nowhere"], 2, /--cluster is devnet, mainnet-beta or localnet/],
  ["llm/run-chain.cjs", () => ["--keypair", "/no-such-key.json"], 1, /no-such-key\.json/],
  ["llm/story-check.cjs", () => ["--pq-upgrade", "--turns", "1"], 1, /--pq-upgrade needs --turns 2 or more/],
  ["packages/model/scripts/close.cjs", () => [], 1, /usage: node packages\/model\/scripts\/close\.ts/],
  ["packages/model/scripts/replay.cjs", () => ["--cluster", "nowhere"], 2, /--cluster is devnet, mainnet-beta or localnet/],
];

for (const [script, args, code, says] of STARTS) {
  test(`node ${script} still starts in the server's image`, { timeout: 30_000 }, async () => {
    const run = await image.run(process.execPath, [script, ...args()], NO_CHAIN);

    assert.match(run.said, says);
    assert.equal(run.code, code, run.said);
  });
}

test("sh deploy/terminal/start.sh still starts the server in the image", { timeout: 30_000 }, async () => {
  const run = await image.run("sh", ["deploy/terminal/start.sh"], NO_CHAIN);

  assert.match(run.said, /node: \S+\/app\/apps\/chain\/target\/release\/neuron-node\n/);
  assert.match(run.said, NO_SERVER_YET);
  assert.equal(run.code, 1, run.said);
});

const BUILT = [
  ["app/llm/target/release/neuron-llm", "model tool"],
  ["app/rollup/target/release/neuron-node", "node"],
  ["src/llm/weights/stand-in", "weights"],
] as const;

for (const [oldPath, what] of BUILT) {
  test(`/${oldPath} still leads to the ${what}`, () => {
    const found = fs.readFileSync(image.at(oldPath), "utf8");

    assert.match(found, new RegExp(`stand-in ${what}`));
  });
}
