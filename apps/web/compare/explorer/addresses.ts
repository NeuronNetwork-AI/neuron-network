import { createHash } from "node:crypto";
import type { Page } from "playwright-core";
import type { Scenario } from "../scenario.ts";
import { decodeBase58, encodeBase58 } from "../../src/bytes/base58.ts";
import { accountMethods, sessionData } from "../../src/explorer/testing/fakeAccounts.ts";
import type { FakeAccount } from "../../src/explorer/testing/fakeAccounts.ts";
import { address, ascii, bytes, filled, key, u32, u64 } from "../../src/explorer/testing/bytes.ts";
import {
  LANE,
  LLM_DEVNET,
  PQ_PROGRAM,
  SYSTEM_PROGRAM,
  TOKEN_PROGRAM,
} from "../../src/explorer/programs/labels.ts";
import { history, lockedModel } from "./devnetNode.ts";
import { liveAccounts, liveNode } from "./liveNode.ts";
import { onDevnet, onLive, press } from "./see.ts";
import { devnetNode } from "./devnetNode.ts";
import { CONVERSATION, LILY_KEY, LILY_SESSION, MODEL, SERVER, SESSION } from "./words.ts";

const SUBJECT = address(50);
const KEYED = address(52);

function recordOf(owner: string): string {
  const seed = [decodeBase58(owner), new TextEncoder().encode("pq"), decodeBase58(PQ_PROGRAM)];
  const hash = createHash("sha256");
  seed.forEach((part) => hash.update(part ?? new Uint8Array()));
  return encodeBase58(Uint8Array.from(hash.digest()));
}

const record: FakeAccount = {
  owner: PQ_PROGRAM,
  data: bytes([1, 1, 1], filled(5, 0), [...(decodeBase58(KEYED) ?? [])], key(7), filled(2, 0)),
};

const story: FakeAccount = {
  owner: LLM_DEVNET,
  data: sessionData({ tokens: [1, 2, 2], prompt: 1, done: 1, model: 42 }),
};

const chat: FakeAccount = {
  owner: LLM_DEVNET,
  data: sessionData({ tokens: [0, 2, 3, 0, 2, 3], prompt: 3, done: 1, model: 42 }),
};

const conversation = {
  value: {
    tokens: [1, 2, 3],
    capacity: 4096,
    status: "waiting",
    request: { slot: 990 },
    text: "<|im_start|>user\nWhy?<|im_end|>\n<|im_start|>assistant\nBecause.<|im_end|>",
    model: MODEL,
    owner: SERVER,
    balance: 5_000_000,
    sampling: { tempQ16: 52_429, minPQ16: 3277 },
  },
};

const mint = address(53);
const token: FakeAccount = {
  owner: TOKEN_PROGRAM,
  data: bytes(key(53), key(44), u64(2_500_000), filled(36, 0), [1], filled(56, 0)),
};

const accounts: Readonly<Record<string, FakeAccount>> = {
  ...liveAccounts,
  [SESSION]: story,
  [SUBJECT]: chat,
  [mint]: { owner: TOKEN_PROGRAM, data: bytes(filled(44, 0), [6, 1], filled(36, 0)) },
  [address(54)]: token,
  [address(55)]: { owner: LLM_DEVNET, data: lockedModel },
  [LLM_DEVNET]: { owner: SYSTEM_PROGRAM, data: bytes([1]), executable: true },
  [CONVERSATION]: { owner: LANE, data: bytes(ascii("NLC1"), u32(0)) },
  [recordOf(KEYED)]: record,
};

const shared = {
  ...accountMethods(accounts),
  getSignaturesForAddress: history.slice(0, 3),
};

const details = (page: Page) => press(page, "Account details");

const ON_DEVNET: readonly (readonly [string, string])[] = [
  ["session", SUBJECT],
  ["story session", SESSION],
  ["model", address(55)],
  ["program", LLM_DEVNET],
  ["token account", address(54)],
  ["token mint", mint],
  ["wallet", SERVER],
];

const onDevnetPages = ON_DEVNET.map(([name, at]) =>
  onDevnet(
    { name: `explorer address ${name}`, path: `#/address/${at}`, act: details },
    devnetNode(shared),
  ),
);

export const addresses: readonly Scenario[] = [
  ...onDevnetPages,
  onDevnet(
    { name: "explorer address missing", path: `#/address/${address(60)}` },
    devnetNode(shared),
  ),
  onLive(
    { name: "explorer address conversation", path: `#/address/${CONVERSATION}` },
    liveNode("lane", { ...shared, getConversation: conversation }),
  ),
  onLive(
    { name: "explorer address character", path: `#/address/${LILY_SESSION}` },
    liveNode("shared", shared),
  ),
  onLive(
    { name: "explorer address voice", path: `#/address/${LILY_KEY}` },
    liveNode("shared", shared),
  ),
  onLive(
    { name: "explorer address two keys", path: `#/address/${KEYED}` },
    liveNode("shared", shared),
  ),
];
