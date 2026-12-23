import { ed25519 } from "@noble/curves/ed25519";
import { PublicKey } from "@solana/web3.js";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { TestContext } from "node:test";
import { createApi } from "../../contract/index.ts";
import { openPicks, picksRoutes } from "../index.ts";
import type { StoryEntry } from "../index.ts";
import { REFUSALS } from "../refusals.ts";
import { DealtSheet, MessageToSign, PicksAnswers, PicksPosted, TakenSheet } from "../schemas.ts";

const CHAIN = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const SECRET = new Uint8Array(32).fill(7);
const WALLET = new PublicKey(ed25519.getPublicKey(SECRET)).toBase58();
const STORY: StoryEntry[] = Array.from({ length: 12 }, (_, i) => ({ type: "line", n: i + 1, chapter: 1, who: "mia", name: "Mia", kind: "speech", question: "What does Mia say?", line: `Line ${i}.`, raw: `Line ${i}, and more` }));

async function pagePosting(t: TestContext) {
  const picks = openPicks({
    log: { add: () => true, info: () => ({ bytes: 0, head: null }) },
    logged: () => {},
    story: (add) => STORY.forEach((entry, i) => add(entry, `hash ${i}`)),
    cast: [{ id: "mia", name: "Mia" }],
    chain: CHAIN,
    saved: null,
    onTaken: () => {},
  });
  const api = createApi({ features: [picksRoutes({ allowed: () => true, file: null, picks })], log: () => {} });
  await api.ready();
  const server = http.createServer((req, res) => api.answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}/feed/picks`;
  return async (body: object): Promise<unknown> => (await fetch(at, { method: "POST", body: JSON.stringify(body) })).json();
}

test("contract and answers agree in all three steps, and in a refusal", async (t) => {
  const post = await pagePosting(t);
  const signedBy = (message: string) => Buffer.from(ed25519.sign(Buffer.from(message), SECRET)).toString("base64");

  const asked = { wallet: WALLET };
  const { sheet, lines } = DealtSheet.parse(await post(asked));
  assert.match(lines[0]?.exact ?? "", /and more$/);
  const marked = { wallet: WALLET, sheet, picks: Array.from({ length: 10 }, () => "good") };
  const { sign } = MessageToSign.parse(await post(marked));
  const signed = { message: sign, signature: signedBy(sign) };
  TakenSheet.parse(await post(signed));

  for (const body of [asked, marked, signed]) assert.ok(PicksPosted.safeParse(body).success, Object.keys(body).join());
  assert.equal(PicksAnswers[400].parse(await post(signed)).error, "again");
});

test("catalogue and contract hold the same refusals, each under its own status", () => {
  const inContract = ([400, 409, 429, 503] as const).flatMap((status) => PicksAnswers[status].shape.error.options.map((code) => `${status} ${code}`));
  const inCatalogue = Object.entries(REFUSALS).map(([code, { status }]) => `${status} ${code}`);

  assert.deepEqual(new Set(inContract), new Set([...inCatalogue, "400 body"]));
});
