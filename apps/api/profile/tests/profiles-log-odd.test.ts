import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { openProfiles } from "../index.ts";
import { found } from "../../../../tests/shared/found.ts";

type Sources = Parameters<typeof openProfiles>[0];

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const AT = "2026-12-12T12:00:00.000Z";
const MIA = { name: "Mia", trait: "shy", type: "cat", love: "the moon" };
const [ann, bob] = [Keypair.generate(), Keypair.generate()];
const [ANN, BOB] = [ann.publicKey.toBase58(), bob.publicKey.toBase58()];
const signedBy = (key: Keypair, message: string) => ({ message, signature: Buffer.from(ed25519.sign(Buffer.from(message), key.secretKey.slice(0, 32))).toString("base64") });
const profileOf = (wallet: string, more: { name?: string } = {}) => ({ type: "profile", wallet, name: null, character: MIA, signature: `signed by ${wallet}`, at: AT, ...more });

function opened(t: TestContext, entries: object[] = [], more: Partial<Sources> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-profiles-odd-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "profiles.jsonl");
  fs.writeFileSync(file, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
  const events: Parameters<Sources["emit"]>[0][] = [];
  const profiles = openProfiles({
    file, asked: () => {}, picked: () => {}, cast: [{ id: "lily", name: "Lily" }], loves: ["the moon", "stars"], chain: CHAIN, chainNo: () => 1, chapterAt: () => AT, turnMs: () => 0,
    saved: null, site: "https://site.test", fonts: path.join(dir, "no-fonts"), emit: (event) => events.push(event), log: () => {}, ...more,
  });
  return { profiles, events };
}

test("a visit with damaged lines doesn't hide the profiles after it", (t) => {
  for (const lines of [[null], "Hello!", {}]) {
    const { profiles } = opened(t, [profileOf(ANN), { type: "visit", wallet: ANN, name: "Mia", lines, ended: AT }, profileOf(BOB)]);
    assert.equal(profiles.get(BOB)?.wallet, BOB);
  }
});

test("a visit with a line that has no words doesn't take its reader's profile away", (t) => {
  const { profiles } = opened(t, [profileOf(ANN), { type: "visit", wallet: ANN, name: "Mia", lines: [{ n: 4, who: "Mia" }], ended: AT }]);
  assert.equal(found(profiles.get(ANN)).visits, 1);
});

test("a visit keeps its whole lines when another of them is damaged", (t) => {
  const whole = { n: 5, who: "Mia", line: "Hello, moon!" };
  const { profiles } = opened(t, [profileOf(ANN), { type: "visit", wallet: ANN, name: "Mia", lines: [null, { n: 4, who: "Mia" }, { who: "Mia", line: "Hi!" }, whole], ended: AT }]);
  assert.deepEqual(found(profiles.get(ANN)).lines, [{ ...whole, at: AT }]);
});

test("a reader's name that isn't text doesn't hide the profiles after it", (t) => {
  const { profiles } = opened(t, [{ ...profileOf(ANN), name: 7 }, profileOf(BOB, { name: "Zed" })]);
  assert.deepEqual([ANN, BOB].map((wallet) => found(profiles.get(wallet)).name), [null, "Zed"]);
});

test("picks with damaged lines don't hide the picks after them", (t) => {
  const { profiles } = opened(t, [], {
    picked: (add) => {
      for (const lines of ["good", {}, 7]) add({ type: "picks", wallet: ANN, lines } as unknown as Parameters<typeof add>[0]);
      add({ type: "picks", wallet: BOB, lines: [{ pick: "good" }] });
    },
  });
  assert.deepEqual(found(profiles.get(BOB)).picks, { sheets: 1, marked: 1 });
});

test("a wallet that only asked questions has no character to show a visit for", (t) => {
  const { profiles } = opened(t, [], { asked: (add) => add({ type: "asked", wallet: ANN, id: "q1", to: "lily", text: "Why?", at: AT }) });
  const { character, visit, questions } = found(profiles.get(ANN));
  assert.deepEqual([character, visit, questions.asked], [null, null, 1]);
});

test("a name signed with two spaces in it is turned down, since it would be shown with one", (t) => {
  const { profiles } = opened(t);
  const { sign } = profiles.prepare({ wallet: ANN, name: "Ann B", character: MIA }, "a");
  assert.throws(() => profiles.submit(signedBy(ann, sign.replace("Ann B", "Ann  B")), "a"), { code: "message" });
});

test("a character that only loves something else now is a change, and is saved", (t) => {
  const { profiles } = opened(t, [profileOf(ANN)]);
  const { sign } = profiles.prepare({ wallet: ANN, character: { ...MIA, love: "stars" } }, "a");
  assert.equal(profiles.submit(signedBy(ann, sign), "a").profile.character?.love, "stars");
});

test("the pages hear of it when a character that is in the story starts to play", (t) => {
  const { profiles, events } = opened(t, [profileOf(ANN)], { saved: { present: [{ guest: { ...MIA, wallet: ANN, by: null, about: "a shy cat who loves the moon", at: AT }, since: AT }] } });
  profiles.guests.announce();
  profiles.guests.playing(1);
  profiles.guests.announce();
  assert.deepEqual(events.map((event) => "readers" in event && event.readers.map(({ playing }) => playing)), [[false], [true]]);
});

test("two wallets logged with the same name don't both get it", (t) => {
  const { profiles } = opened(t, [profileOf(ANN, { name: "Zed" }), profileOf(BOB, { name: "zed" })]);
  assert.deepEqual([ANN, BOB].map((wallet) => found(profiles.get(wallet)).name), ["Zed", null]);
});
