import { ed25519 } from "@noble/curves/ed25519";
import { PublicKey } from "@solana/web3.js";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { TestContext } from "node:test";
import { createApi } from "../../contract/index.ts";
import { openProfiles, profileRoutes } from "../index.ts";
import { REFUSAL_STATUS } from "../refusals.ts";
import { MessageToSign, NoProfile, PostAnswers, ProfilePosted, SavedProfile, ShownProfile } from "../schemas.ts";

const CHAIN = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const SECRET = new Uint8Array(32).fill(7);
const WALLET = new PublicKey(ed25519.getPublicKey(SECRET)).toBase58();
const MIA = { name: "Mia", trait: "shy", type: "cat", love: "the moon" };

async function pageAsking(t: TestContext) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-12T12:00:00.000Z") });
  const profiles = openProfiles({
    file: null,
    asked: () => {},
    picked: () => {},
    cast: [{ id: "lily", name: "Lily" }],
    loves: ["the moon"],
    chain: CHAIN,
    chainNo: () => 1,
    chapterAt: () => "2026-12-12T11:58:00.000Z",
    turnMs: () => 4000,
    saved: null,
    site: "https://site.test",
    fonts: "/no-fonts",
    emit: () => {},
    log: () => {},
  });
  const api = createApi({ features: [profileRoutes({ allowed: () => true, file: null, site: "https://site.test", profiles })], log: () => {} });
  await api.ready();
  const server = http.createServer((req, res) => api.answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}/feed/profile`;
  const post = async (body: object): Promise<unknown> => (await fetch(at, { method: "POST", body: JSON.stringify(body) })).json();
  const signedBy = (message: string) => Buffer.from(ed25519.sign(Buffer.from(message), SECRET)).toString("base64");
  const show = async (): Promise<unknown> => (await fetch(`${at}?wallet=${WALLET}`)).json();
  return { profiles, post, show, signedBy };
}

test("contract and answers agree in both steps of a profile, and in a refusal", async (t) => {
  const { post, signedBy } = await pageAsking(t);

  const wanted = { wallet: WALLET, name: "Zed", character: MIA, visit: true };
  const { sign } = MessageToSign.parse(await post(wanted));
  const signed = { message: sign, signature: signedBy(sign) };
  assert.equal(SavedProfile.parse(await post(signed)).profile.visit?.state, "waiting");

  for (const body of [wanted, { wallet: WALLET, character: MIA }, signed]) assert.ok(ProfilePosted.safeParse(body).success, Object.keys(body).join());
  assert.equal(PostAnswers[400].parse(await post(signed)).error, "again");
});

test("contract and answers agree on a profile at every stage of its character's visit", async (t) => {
  const { profiles, post, show, signedBy } = await pageAsking(t);
  const { guests } = profiles;
  const send = async (character: object, visit: boolean) => {
    const { sign } = MessageToSign.parse(await post({ wallet: WALLET, character, visit }));
    return SavedProfile.parse(await post({ message: sign, signature: signedBy(sign) }));
  };

  NoProfile.parse(await show());
  profiles.noteAsk({ type: "asked", id: "q", wallet: WALLET, to: "lily", text: "Why?" });
  assert.equal(ShownProfile.parse(await show()).character, null);
  await send(MIA, true);
  assert.deepEqual(ShownProfile.parse(await show()).visit, { state: "waiting", ahead: 0, wait: 10 });
  guests.turn(1);
  assert.equal(ShownProfile.parse(await show()).visit?.state, "now");
  for (const who of [null, "Mia", "Lily"]) {
    guests.turn(1);
    guests.wrote({ n: 40, who, line: "Hello!" });
  }
  profiles.noteAsk({ type: "answered", id: "q", wallet: WALLET, n: 43, line: "Because." });
  const staying = ShownProfile.parse(await show());
  assert.deepEqual([staying.visit?.staying, staying.share?.path, staying.questions.recent[0]?.n], [true, `/feed/share/${WALLET}/40`, 43]);
  t.mock.timers.tick(60_000);
  assert.equal((await send({ ...MIA, name: "Tom" }, false)).profile.visit?.was, "Mia");
});

test("every reason to turn a profile down is in the contract, under its own status", () => {
  const inContract = ([400, 429, 503] as const).flatMap((status) => PostAnswers[status].shape.error.options.map((code) => `${status} ${code}`));
  const inCode = Object.entries(REFUSAL_STATUS).map(([code, status]) => `${status} ${code}`);

  assert.deepEqual(new Set(inContract), new Set([...inCode, "400 body"]));
});
