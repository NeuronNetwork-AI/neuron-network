import { bytes, filled, u16, u32, u64, u8 } from "../../src/explorer/testing/bytes.ts";
import type { FakeInstruction } from "../../src/explorer/testing/transactions.ts";
import { LANE, LLM_DEVNET } from "../../src/explorer/programs/labels.ts";
import { CONVERSATION, MODEL, SERVER } from "./words.ts";

export const startSession = (session: string): FakeInstruction => ({
  program: LLM_DEVNET,
  accounts: [session, MODEL, SERVER],
  data: bytes(u8(3), u16(1500), u32(0), u32(0), u64(1), u16(2), u16(3), u16(4), u16(5), u16(6)),
});

export const step = (session: string): FakeInstruction => ({
  program: LLM_DEVNET,
  accounts: [session, MODEL],
  data: bytes(u8(4), u16(0xffff), u32(0)),
});

export const ask = (conversation = CONVERSATION): FakeInstruction[] => [
  {
    program: LANE,
    accounts: [conversation, SERVER],
    data: bytes(u8(1), u32(0), u32(2), u32(3)),
  },
  {
    program: LANE,
    accounts: [conversation, SERVER, MODEL, SERVER],
    data: bytes(u8(2), u32(200), filled(8, 0xff)),
  },
];

export const saidLogs = (written: string, done = 0) => [
  `Program ${LLM_DEVNET} invoke [1]`,
  "Program log: units 300 tokens 2 pos 9 done " + done,
  ...(written ? [`Program log: ${written}`] : []),
  `Program ${LLM_DEVNET} success`,
];
