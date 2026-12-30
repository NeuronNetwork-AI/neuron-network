// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { fakeNode } from "./testing/fakeNode.ts";
import { QUIET_CHAIN, liveInfo } from "./testing/liveNode.ts";
import { imagesIn, openExplorer, rememberOtherNetwork } from "./testing/openExplorer.tsx";
import { SIGNATURE, transaction } from "./testing/transactions.ts";
import { LANE, LLM_DEVNET } from "./programs/labels.ts";

const HOSTILE = '<img src=x onerror="alert(1)">';
const ADDRESS = "Vote111111111111111111111111111111111111111";

const openTransaction = (result: unknown) =>
  openExplorer(
    `?network=devnet#/tx/${SIGNATURE}`,
    fakeNode({ methods: { getTransaction: result } }),
  );

test("markup in a transaction's program logs and account keys is shown as text", async () => {
  const fake = { instructions: [{ program: HOSTILE }], logs: [HOSTILE] };
  const { view } = openTransaction(transaction(fake));

  await screen.findAllByTitle(HOSTILE);

  expect(view().querySelector("pre")?.textContent).toBe(HOSTILE);
  expect(imagesIn(view())).toBe(0);
});

test("markup in the words the model wrote is shown as text", async () => {
  const logs = [
    `Program ${LLM_DEVNET} invoke [1]`,
    "Program log: units 1 tokens 1 pos 1 done 0",
    `Program log: ${HOSTILE}`,
    `Program ${LLM_DEVNET} success`,
  ];
  const step = { program: LLM_DEVNET, data: Uint8Array.from([4, 1, 0, 0, 0, 0, 0]) };
  const { view } = openTransaction(transaction({ instructions: [step], logs }));

  await screen.findByRole("heading", { name: "What the model wrote" });

  expect(screen.getByText(`“${HOSTILE}”`)).toBeDefined();
  expect(imagesIn(view())).toBe(0);
});

test("markup in why a transaction failed is shown as text", async () => {
  const err = { InstructionError: HOSTILE };
  const { view } = openTransaction(transaction({ instructions: [], err }));

  await screen.findByText(JSON.stringify(err));

  expect(imagesIn(view())).toBe(0);
});

test("markup in an error the network sends back is shown as text", async () => {
  const error = { code: -32000, message: HOSTILE };
  const { view } = openTransaction({ error });

  expect(await screen.findByText(HOSTILE)).toBeDefined();
  expect(imagesIn(view())).toBe(0);
});

test("markup in a character's name and line is shown as text on the overview", async () => {
  const cast = [{ id: "lily", name: HOSTILE, session: "s", lines: 2 }];
  const turn = { n: 1, who: "lily", name: HOSTILE, line: HOSTILE };
  const turns = [{ ...turn, slots: [4, 5], stepTxs: 3, promptTx: HOSTILE }];
  const info = liveInfo({ cast, turns });
  const { view } = openExplorer("?network=live", fakeNode({ methods: QUIET_CHAIN, info }));

  await screen.findByRole("heading", { name: "The cast" });
  await screen.findAllByText(`“${HOSTILE}”`);

  expect(view().querySelector("li span")?.textContent).toBe(HOSTILE);
  expect(imagesIn(view())).toBe(0);
});

const conversationOf = (text: string) => ({
  value: {
    tokens: [1],
    capacity: 8,
    status: "ready",
    text,
    model: HOSTILE,
    owner: HOSTILE,
    balance: 0,
    sampling: { tempQ16: 0, minPQ16: 0 },
  },
});

const laneAccount = {
  value: {
    owner: LANE,
    lamports: 1,
    executable: false,
    data: [btoa("NLC1".padEnd(64, "\0")), "base64"],
  },
};

test.for([
  ["chat messages", `<|im_start|>user\n${HOSTILE}<|im_end|>`, `Asked: ${HOSTILE}`],
  ["plain text", HOSTILE, HOSTILE],
] as const)("markup in a lane conversation's %s is shown as text", async ([, text, shown]) => {
  const methods = {
    getAccountInfo: laneAccount,
    getSignaturesForAddress: [],
    getConversation: conversationOf(text),
  };
  const { view } = openExplorer(`?network=devnet#/address/${ADDRESS}`, fakeNode({ methods }));

  await screen.findByRole("heading", { name: "What this conversation holds" });

  expect(view().textContent).toContain(shown);
  expect(imagesIn(view())).toBe(0);
});

test("markup in a block's hash, roots and answers is shown as text", async () => {
  const answer = {
    conversation: HOSTILE,
    requestSlot: 1,
    tokens: [1],
    text: HOSTILE,
    ended: "turn",
  };
  const neuron = { stateRoot: HOSTILE, txRoot: HOSTILE, laneRoot: HOSTILE, answers: [answer] };
  const block = {
    blockTime: null,
    parentSlot: 8,
    blockhash: HOSTILE,
    previousBlockhash: "p",
    transactions: [],
    neuron,
  };
  const { view } = openExplorer(
    "?network=devnet#/block/9",
    fakeNode({ methods: { getBlock: block } }),
  );

  await screen.findByRole("heading", { name: "Answers" });

  expect(view().textContent.split(HOSTILE).length).toBeGreaterThan(4);
  expect(imagesIn(view())).toBe(0);
});

test("markup in another network's version, genesis hash, health and block hashes is shown as text", async () => {
  rememberOtherNetwork();
  const methods = {
    getSlot: 40,
    getMultipleAccounts: { value: [] },
    getVersion: { "solana-core": HOSTILE },
    getGenesisHash: HOSTILE,
    getHealth: { error: { code: -32005, message: HOSTILE } },
    getBlocks: [39],
    getBlock: { blockhash: HOSTILE, signatures: [], blockTime: null },
  };
  const { view } = openExplorer("", fakeNode({ methods }));

  await screen.findByTitle(HOSTILE);

  expect(view().textContent).toContain(`Genesis hash ${HOSTILE}`);
  expect(view().textContent).toContain(`version ${HOSTILE}`);
  expect(screen.getAllByText(HOSTILE).length).toBeGreaterThanOrEqual(1);
  expect(imagesIn(view())).toBe(0);
});
