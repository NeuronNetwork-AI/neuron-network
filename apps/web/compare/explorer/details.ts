import type { Page } from "playwright-core";
import type { Scenario } from "../scenario.ts";
import { transaction } from "../../src/explorer/testing/transactions.ts";
import { address, bytes, filled, key, u64, u32, u8 } from "../../src/explorer/testing/bytes.ts";
import {
  COMPUTE_BUDGET_PROGRAM,
  LANE,
  LLM_DEVNET,
  PQ_PROGRAM,
  SYSTEM_PROGRAM,
} from "../../src/explorer/programs/labels.ts";
import { PROMPT_SLOT } from "./blocks.ts";
import { devnetNode } from "./devnetNode.ts";
import { ask, saidLogs, startSession, step } from "./instructions.ts";
import { liveNode } from "./liveNode.ts";
import { onDevnet, onLive, press } from "./see.ts";
import { CONVERSATION, MODEL, SERVER, SESSION, signature, timeOf } from "./words.ts";

type Fake = Parameters<typeof transaction>[0];

const made = (fake: Fake) => ({
  ...transaction({ signer: SERVER, signature: signature(1), ...fake }),
  slot: PROMPT_SLOT,
  blockTime: timeOf(PROMPT_SLOT),
});

const transfer = {
  program: SYSTEM_PROGRAM,
  accounts: [SERVER, MODEL],
  data: bytes(u32(2), u64(1_000_000)),
};
const budget = { program: COMPUTE_BUDGET_PROGRAM, data: bytes(u8(2), u32(400_000)) };
const close = {
  program: LLM_DEVNET,
  accounts: [SESSION, SERVER, SERVER],
  data: bytes(u8(7)),
};
const register = {
  program: PQ_PROGRAM,
  accounts: [MODEL, SERVER],
  data: bytes(u8(0), u8(1), filled(1312, 3)),
};
const attest = {
  program: PQ_PROGRAM,
  accounts: [SERVER],
  data: bytes(u8(3), u8(1), key(44), key(5), filled(2420, 6)),
};

const required = {
  program: PQ_PROGRAM,
  accounts: [MODEL, SERVER],
  data: bytes(u8(1), u8(1), key(4)),
};
const rotate = {
  program: PQ_PROGRAM,
  accounts: [MODEL, SERVER],
  data: bytes(u8(2), u8(2), key(4), filled(10, 1)),
};
const opened = { program: LANE, accounts: [CONVERSATION, SERVER], data: bytes(u8(6)) };

const DEVNET_KINDS: readonly (readonly [string, Fake])[] = [
  ["step", { instructions: [step(SESSION)], logs: saidLogs(" upon a time") }],
  ["finished step", { instructions: [step(SESSION)], logs: saidLogs("", 1) }],
  ["start session", { instructions: [startSession(SESSION)] }],
  ["close session", { instructions: [close] }],
  ["transfer", { instructions: [budget, transfer], inner: [transfer] }],
  ["failed", { instructions: [transfer], err: { InstructionError: [0, "Custom"] } }],
  ["key register", { instructions: [register] }],
  ["key required", { instructions: [required] }],
  ["key rotate", { instructions: [rotate] }],
  ["step without words", { instructions: [step(SESSION)], logs: saidLogs("") }],
  ["several programs", { instructions: [budget, { program: address(80) }] }],
  ["lane open", { instructions: [opened] }],
];

const signatureHash = `#/tx/${signature(1)}`;

const folds = async (page: Page) => {
  for (const words of ["Instructions", "Accounts", "Program logs"]) await press(page, words);
};

const transactions: Scenario[] = [
  ...DEVNET_KINDS.map(([name, fake]) =>
    onDevnet(
      { name: `explorer tx ${name}`, path: signatureHash, act: folds },
      devnetNode({ getTransaction: made(fake) }),
    ),
  ),
  onDevnet(
    { name: "explorer tx missing", path: signatureHash },
    devnetNode({ getTransaction: null }),
  ),
  onLive(
    { name: "explorer tx ask", path: signatureHash },
    liveNode("lane", { getTransaction: made({ instructions: ask() }) }),
  ),
  onLive(
    { name: "explorer tx two keys", path: signatureHash, act: folds },
    liveNode("shared", {
      getTransaction: made({ instructions: [step(SESSION), attest], logs: saidLogs(" upon") }),
    }),
  ),
];

const openBlock = async (page: Page) => {
  await press(page, "Block details");
};

const blocks: Scenario[] = [
  onLive({ name: "explorer block steps", path: "#/block/990", act: openBlock }, liveNode("shared")),
  onLive(
    {
      name: "explorer block every transaction",
      path: "#/block/990",
      act: (page) => press(page, "Every transaction, one by one"),
    },
    liveNode("shared"),
  ),
  onLive({ name: "explorer block start", path: `#/block/${PROMPT_SLOT}` }, liveNode("shared")),
  onLive(
    { name: "explorer block answer", path: `#/block/${PROMPT_SLOT + 2}`, act: openBlock },
    liveNode("lane"),
  ),
  onLive({ name: "explorer block ask", path: `#/block/${PROMPT_SLOT}` }, liveNode("lane")),
  onDevnet(
    { name: "explorer block skipped", path: "#/block/9" },
    devnetNode({ getBlock: { error: { code: -32007, message: "Skipped" } } }),
  ),
  onDevnet(
    { name: "explorer block too old", path: "#/block/9" },
    devnetNode({ getBlock: { error: { code: -32001, message: "first available block: 500" } } }),
  ),
  onDevnet({ name: "explorer block missing", path: "#/block/9" }, devnetNode({ getBlock: null })),
  onDevnet({ name: "explorer block bare", path: "#/block/9" }, devnetNode({ getBlock: {} })),
];

export const details: readonly Scenario[] = [...transactions, ...blocks];
