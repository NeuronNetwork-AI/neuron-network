// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { DEVNET } from "./network/endpoint.ts";
import { fakeNode, reply } from "./testing/fakeNode.ts";
import { down, openExplorer, rememberOtherNetwork } from "./testing/openExplorer.tsx";
import { SIGNATURE } from "./testing/transactions.ts";

const ADDRESS = "Vote111111111111111111111111111111111111111";

test.for([
  [
    "a devnet that can't be reached",
    "?network=devnet",
    down,
    "Can't reach Solana's devnet right now.",
  ],
  [
    "a devnet answering something that isn't JSON",
    "?network=devnet",
    async () => reply(200, "<html>"),
    "Can't reach Solana's devnet right now.",
  ],
  [
    "a live chain picked by link and unreachable",
    "?network=live",
    down,
    "The live characters can't be reached right now.",
  ],
] as const)("%s says so", async ([, address, fetch, words]) => {
  openExplorer(address, fetch);

  expect(await screen.findByText(words)).toBeDefined();
  expect(screen.getAllByText("Can't reach this network")).toHaveLength(2);
});

test("a live chain nobody picked falls back to devnet and says so", async () => {
  openExplorer("", (url) => (url === DEVNET ? Promise.resolve(reply(503, {})) : down(url)));

  expect(await screen.findByText("Solana's devnet is busy.")).toBeDefined();
  const fallback = screen.getByText(/so this is Solana devnet/);
  expect(fallback.hidden).toBe(false);
  expect(screen.getByRole("button", { name: "Try Neuron Network again" })).toBeDefined();
});

test.for([
  [429, "Solana's devnet is busy."],
  [401, "This network needs an access token (401). Add it under Other…."],
] as const)("a network answering %i says why", async ([status, words]) => {
  openExplorer("?network=devnet", async () => reply(status, {}));

  expect(await screen.findByText(words)).toBeDefined();
});

test.for([
  [-32007, "Skipped", "There's no block 9. That slot was skipped."],
  [-32004, "Not available", "Block 9 isn't available. It may not have been made yet."],
  [
    -32001,
    "cleaned up, first available block: 5000",
    "Block 9 is too old to show here. Solana devnet keeps only its recent blocks, from about 5,000 on.",
  ],
] as const)("a block refused with %i is explained", async ([code, message, words]) => {
  const methods = { getBlock: { error: { code, message } } };
  openExplorer("?network=devnet#/block/9", fakeNode({ methods }));

  expect(await screen.findByText(words)).toBeDefined();
});

test("a block that is too old offers one a little newer than the oldest kept", async () => {
  const error = { code: -32001, message: "first available block: 5000" };
  openExplorer("?network=devnet#/block/9", fakeNode({ methods: { getBlock: { error } } }));

  const offer = await screen.findByRole("link", { name: "Go to block 5,120" });

  expect(offer.getAttribute("href")).toBe("#/block/5120");
});

test.for([
  [
    "a block the network has nothing for",
    "#/block/9",
    { getBlock: null },
    "There's no block 9 on Solana devnet.",
  ],
  [
    "a block number too large to be one",
    "#/block/99999999999999999999",
    {},
    "That isn't a valid block number.",
  ],
  [
    "a transaction the network doesn't have",
    `#/tx/${SIGNATURE}`,
    { getTransaction: null },
    "This transaction isn't on Solana devnet. It may be on the other network, too old for this RPC to keep, or not landed yet.",
  ],
  [
    "a signature with other characters in it",
    "#/tx/not-a-signature",
    {},
    "That isn't a valid transaction signature.",
  ],
] as const)("%s is said so", async ([, hash, methods, words]) => {
  openExplorer(`?network=devnet${hash}`, fakeNode({ methods }));

  expect(await screen.findByText(words)).toBeDefined();
});

test("an address with no account says it doesn't exist here", async () => {
  const methods = { getAccountInfo: { value: null }, getSignaturesForAddress: [] };
  openExplorer(`?network=devnet#/address/${ADDRESS}`, fakeNode({ methods }));

  const words =
    "This account doesn't exist on Solana devnet. It may be on the other network, or it was closed.";

  expect(await screen.findByText(words)).toBeDefined();
});

test.for([
  ["another network with no blocks says none yet", { getBlocks: [] }, /^No blocks yet\.$/],
  [
    "a network that can't list blocks says so",
    {},
    /so recent blocks can't be listed\. Search for a transaction or address instead\./,
  ],
] as const)("%s", async ([, extra, words]) => {
  rememberOtherNetwork();
  const methods = { getSlot: 7, getMultipleAccounts: { value: [] }, ...extra };
  openExplorer("", fakeNode({ methods }));

  expect(
    await screen.findByText((_, element) => {
      return element?.tagName === "P" && words.test(element.textContent);
    }),
  ).toBeDefined();
  expect(screen.getByText("Latest block").nextElementSibling?.textContent).toBe("7");
});

test("a block with no parent number says so instead of linking to nothing", async () => {
  const block = {
    blockTime: null,
    blockhash: "h",
    previousBlockhash: "p",
    transactions: [],
  };
  openExplorer("?network=devnet#/block/9", fakeNode({ methods: { getBlock: block } }));

  expect(await screen.findByText("Number not given")).toBeDefined();
  expect(screen.queryByText("NaN")).toBeNull();
});
