import { accountMethods, sessionData } from "../../src/explorer/testing/fakeAccounts.ts";
import type { FakeAccount } from "../../src/explorer/testing/fakeAccounts.ts";
import { ascii, bytes, filled, key, u32 } from "../../src/explorer/testing/bytes.ts";
import type { NodeScript } from "../../src/explorer/testing/fakeNode.ts";
import {
  LLM_DEVNET,
  LLM_DEVNET_MODEL,
  LLM_DEVNET_STORY,
} from "../../src/explorer/programs/labels.ts";
import { transaction } from "../../src/explorer/testing/transactions.ts";
import { saidLogs, step } from "./instructions.ts";
import { blockOf, slotsBetween } from "./blocks.ts";
import { HEAD, modelAccount, SERVER, signature, timeOf } from "./words.ts";

const story = sessionData({ tokens: [1, 2, 2], prompt: 1, done: 1, model: 42 });

export const lockedModel = bytes(
  ascii("NMDL"),
  u32(1),
  u32(5000),
  u32(1),
  key(2),
  key(0xab),
  filled(16, 0),
);

const program: FakeAccount = { owner: LLM_DEVNET, data: bytes([1]), executable: true };

const accounts: Readonly<Record<string, FakeAccount>> = {
  [LLM_DEVNET]: program,
  [LLM_DEVNET_MODEL]: modelAccount,
  [LLM_DEVNET_STORY]: { owner: LLM_DEVNET, data: story },
};

export const history = [1, 2, 3, 4].map((tag) => ({
  signature: signature(tag),
  slot: HEAD - tag * 7,
  blockTime: timeOf(HEAD - tag * 7),
  err: tag === 3 ? { InstructionError: [0, "Custom"] } : null,
}));

const stepped = (asked: string) => ({
  ...transaction({
    signer: SERVER,
    instructions: [step(LLM_DEVNET_STORY)],
    logs: saidLogs(asked === signature(4) ? "" : " upon a time"),
    signature: asked,
  }),
  slot: HEAD - 7,
  blockTime: timeOf(HEAD - 7),
});

export const statusMethods = {
  getSlot: HEAD,
  getBlockHeight: HEAD - 3,
  getTransactionCount: 4321,
  getHealth: "ok",
  getVersion: { "solana-core": "2.1.0" },
  getGenesisHash: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  getBlocks: ([first, last]: [number, number]) => slotsBetween(first, last),
  getBlock: ([slot, options]: [number, { transactionDetails: string }]) =>
    blockOf(slot, false, options.transactionDetails),
};

export function devnetNode(extra: Record<string, unknown> = {}): NodeScript {
  return {
    methods: {
      ...statusMethods,
      ...accountMethods(accounts),
      getSignaturesForAddress: history,
      getTransaction: ([asked]: [string]) => stepped(asked),
      ...extra,
    },
  };
}

export function otherNode(extra: Record<string, unknown> = {}): NodeScript {
  return { methods: { ...statusMethods, ...accountMethods({}), ...extra } };
}
