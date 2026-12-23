import { expect, test } from "vite-plus/test";
import { readBlock } from "./reads/block.ts";
import { readTransaction } from "./reads/transaction.ts";
import { readAddress } from "./reads/address.ts";
import type { Reading } from "./reading.ts";
import { fakeNode, reply } from "./testing/fakeNode.ts";
import { openOldPage, textsOf } from "./testing/oldPage.ts";
import { noPause, readingOf } from "./testing/reading.ts";
import { SIGNATURE } from "./testing/transactions.ts";
import { createRpc } from "./rpc/client.ts";
import { DEVNET, LOCAL_ROLLUP } from "./network/endpoint.ts";
import { textOf } from "./words/parts.ts";
import { failureWords } from "./words/failureWords.ts";

type Fetch = (url: string, request?: RequestInit) => Promise<Response>;

async function bothWays(
  hash: string,
  read: (reading: Reading) => Promise<unknown>,
  endpoint: string,
  fetch: Fetch,
) {
  const visit = endpoint === DEVNET ? { fetch } : { fetch, endpoint };
  const view = await openOldPage({ methods: {} }, hash, visit);
  const old = {
    headline: textsOf(view, ".notice p:first-child")[0],
    offers: textsOf(view, ".notice__actions > *"),
    tech: textsOf(view, ".notice__tech").filter((text) => !text.startsWith("The server")),
  };
  const base = await readingOf({ methods: {} });
  const rpc = createRpc({ endpoint, token: "", fetch, deadline: () => null });
  const failure = await read({ ...base, endpoint, rpc }).then(
    () => null,
    (error: unknown) => error,
  );
  const place = { endpoint, liveEndpoint: base.liveEndpoint, origin: location.origin };
  const words = failureWords(failure, place);
  const tech = textOf(words.tech);
  const now = {
    headline: `${textOf(words.headline)}${words.rest}`,
    offers: words.offers.map((offer) => offer.label),
    tech: tech && !tech.startsWith("The server") ? [tech] : [],
  };
  return { old, now };
}

const block = (reading: Reading) => readBlock(reading, "9");
const refused = (code: number, message = "") =>
  fakeNode({ methods: { getBlock: { error: { code, message } } } });
const down: Fetch = () => Promise.reject(new TypeError("down"));

const failures: [string, Fetch][] = [
  ["a devnet that cannot be reached", down],
  ["an answer that is not JSON", async () => reply(200, "<html>")],
  ["a busy network", async () => reply(429, {})],
  ["a network that wants a token", async () => reply(401, {})],
  ["an answer that refuses", async () => reply(404, {})],
  ["a skipped slot", refused(-32007)],
  ["a block not made yet", refused(-32004)],
  ["a block too old for the server", refused(-32009)],
  ["a block older than the node keeps", refused(-32001, "first available block: 5000")],
  ["a network without getBlock", fakeNode({ methods: {} })],
  ["a block that is not there", fakeNode({ methods: { getBlock: null } })],
  ["an error of the network's own", refused(-32000, "boom")],
];

test.each(failures)("words %s as the old page does", async (_, fetch) => {
  const { old, now } = await bothWays("#/block/9", block, DEVNET, fetch);

  expect(now).toEqual(old);
});

test.each([LOCAL_ROLLUP, "http://127.0.0.1:8899", "https://rpc.example/path?api-key=1"])(
  "words an unreachable %s as the old page does",
  async (endpoint) => {
    const { old, now } = await bothWays("#/block/9", block, endpoint, down);

    expect(now).toEqual(old);
  },
);

const refusals: [string, string, (reading: Reading) => Promise<unknown>][] = [
  [
    "a block number too large",
    "#/block/99999999999999999999",
    (r) => readBlock(r, "99999999999999999999"),
  ],
  [
    "a signature that is not one",
    "#/tx/not-a-signature",
    (r) => readTransaction(r, "not-a-signature"),
  ],
  ["a transaction that is not there", `#/tx/${SIGNATURE}`, (r) => readTransaction(r, SIGNATURE)],
  ["an address that is not one", "#/address/abc", (r) => readAddress(r, "abc", noPause)],
];

test.each(refusals)("refuses %s as the old page does", async (_, hash, read) => {
  const fetch = fakeNode({ methods: { getTransaction: null } });

  const { old, now } = await bothWays(hash, read, DEVNET, fetch);

  expect(now).toEqual(old);
});
