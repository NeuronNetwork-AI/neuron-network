import { expect, test } from "vite-plus/test";
import { transaction } from "../testing/transactions.ts";
import { parseAccountInfo, parseSignatures } from "./parseAccount.ts";
import { parseBlock } from "./parseBlock.ts";
import { parseConversation } from "./parseConversation.ts";
import { parseTransaction } from "./parseTransaction.ts";
import { parseInfo } from "../live/parseInfo.ts";

const good = () => transaction({ instructions: [{ program: "P" }] });
const withMeta = (over: object) => ({ ...good(), meta: { ...good().meta, ...over } });

test("reads a well formed transaction", () => {
  expect(parseTransaction(good())?.meta.fee).toBe(5000);
});

test("reads a transaction without meta as one that cost nothing", () => {
  expect(parseTransaction({ ...good(), meta: null })?.meta).toMatchObject({ fee: 0, logs: [] });
});

test.each([
  ["nothing", null],
  ["text", "tx"],
  ["a negative fee", withMeta({ fee: -1 })],
  ["a fee that is text", withMeta({ fee: "5000" })],
  ["half a compute unit", withMeta({ computeUnitsConsumed: 0.5 })],
  ["logs that are not text", withMeta({ logMessages: [1] })],
  ["a negative balance", withMeta({ preBalances: [-5] })],
  ["a negative slot", { ...good(), slot: -1 }],
  [
    "an instruction naming a key that is not there",
    withMeta({ innerInstructions: [{ index: 0, instructions: [{ programIdIndex: 40 }] }] }),
  ],
])("cannot read a transaction with %s", (_, sent) => {
  expect(parseTransaction(sent)).toBeNull();
});

test.each([
  ["a block that is a number", 5],
  ["a transaction it cannot read", { transactions: [{}] }],
  ["an answer with no conversation", { neuron: { answers: [{ requestSlot: 1, tokens: [] }] } }],
])("cannot read %s", (_, block) => {
  expect(parseBlock(block)).toBeNull();
});

const account = { owner: "o", lamports: 1, data: ["AQ==", "base64"] };

test("tells a missing account from one it cannot read", () => {
  expect(parseAccountInfo({ value: null })).toBe("absent");
  expect(parseAccountInfo({})).toBeNull();
});

test.each([
  ["negative lamports", { ...account, lamports: -1 }],
  ["data that is not base64", { ...account, data: ["!", "base64"] }],
  ["no owner", { ...account, owner: undefined }],
])("cannot read an account with %s", (_, value) => {
  expect(parseAccountInfo({ value })).toBeNull();
});

test("cannot read a signature list with a bad entry", () => {
  expect(parseSignatures([{ signature: "s", slot: "9" }])).toBeNull();
});

test("cannot read a conversation with a negative balance", () => {
  const value = { tokens: [], capacity: 1, status: "s", model: "m", owner: "o", balance: -1 };

  expect(parseConversation({ value })).toBeNull();
});

const info = { chain: 1, program: "p", model: "m", cast: [], turns: [] };
const turn = { n: 1, who: "a", name: "A" };

test.each([
  ["a turn ending before it starts", { ...info, turns: [{ ...turn, slots: [9, 3] }] }],
  ["a turn over a billion blocks", { ...info, turns: [{ ...turn, slots: [0, 1e9] }] }],
  ["no cast", { ...info, cast: undefined }],
])("cannot read a terminal's info with %s", (_, sent) => {
  expect(parseInfo(sent)).toBeNull();
});
