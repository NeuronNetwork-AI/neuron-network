import { LANE, LLM_DEVNET, PQ_PROGRAM } from "../programs/labels.ts";
import * as labels from "../programs/labels.ts";
import { address, ascii, bytes, filled, key, u16, u32, u64, u8 } from "./bytes.ts";
import type { FakeInstruction } from "./transactions.ts";

const WHO = [address(11), address(12), address(13), address(14), address(15)];
const some = (count: number) => WHO.slice(0, count);

const llm = (data: Uint8Array, accounts = some(3)): FakeInstruction => ({
  program: LLM_DEVNET,
  accounts,
  data,
});
const lane = (data: Uint8Array, accounts = some(4)): FakeInstruction => ({
  program: LANE,
  accounts,
  data,
});

export const LLM_INSTRUCTIONS: readonly FakeInstruction[] = [
  llm(bytes(u8(0), u32(12_345)), some(2)),
  llm(bytes(u8(1), u32(4096), filled(7, 1)), some(2)),
  llm(bytes(u8(2)), some(2)),
  llm(bytes(u8(3), u16(1500), u32(0), u32(0), u64(1), u16(0), u16(2))),
  llm(bytes(u8(3), u16(20), u32(52_429), u32(3277), u64(77n), u16(5))),
  llm(bytes(u8(4), u16(0xffff), u32(0)), some(5)),
  llm(bytes(u8(4), u16(1234), u32(200_000)), some(2)),
  llm(bytes(u8(5)), some(3)),
  llm(bytes(u8(6)), some(5)),
  llm(bytes(u8(7)), some(2)),
  llm(bytes(u8(8), u16(96), u16(1), u16(2), u16(3))),
  llm(
    bytes(u8(9), u16(2048), u16(1), u16(64), u32(65_536), u32(6554), u64(5), u32(72_090), u16(48)),
    some(4),
  ),
  llm(bytes(u8(9), u16(9), u16(3), u16(9), u32(0), u32(0), u64(0), u32(65_536), u16(0), u16(1))),
  llm(bytes(u8(10), u32(3000))),
  llm(bytes(u8(99))),
];

export const LANE_INSTRUCTIONS: readonly FakeInstruction[] = [
  lane(
    bytes(
      u8(0),
      u64(18_000_000_000_000_000_001n),
      u32(4096),
      u32(0),
      u32(0),
      u32(65_536),
      u32(0),
      u64(3),
    ),
  ),
  lane(
    bytes(
      u8(0),
      u64(2),
      u32(512),
      u32(45_875),
      u32(3277),
      u32(72_090),
      u32(64),
      u64(9_007_199_254_740_993n),
    ),
  ),
  lane(bytes(u8(1), u32(1), u32(2), u32(3)), some(2)),
  lane(bytes(u8(2), u32(200), filled(8, 0xff))),
  lane(bytes(u8(2), u32(50), u64(1_000_000))),
  lane(bytes(u8(3)), some(2)),
  lane(bytes(u8(4), u32(0)), some(2)),
  lane(bytes(u8(4), u32(1200)), some(2)),
  lane(bytes(u8(5), u64(123_456_789)), some(2)),
  lane(bytes(u8(6)), some(2)),
  lane(bytes(u8(42))),
];

const native = (program: string, data: Uint8Array): FakeInstruction => ({
  program,
  accounts: some(2),
  data,
});

export const NATIVE_INSTRUCTIONS: readonly FakeInstruction[] = [
  native(labels.SYSTEM_PROGRAM, bytes(u32(0), u64(1_000_000), u64(165), key(1))),
  native(labels.SYSTEM_PROGRAM, bytes(u32(1), key(1))),
  native(labels.SYSTEM_PROGRAM, bytes(u32(2), u64(18_446_744_073_709_551_615n))),
  native(labels.SYSTEM_PROGRAM, bytes(u32(3))),
  native(labels.SYSTEM_PROGRAM, bytes(u32(8), u64(10))),
  native(labels.SYSTEM_PROGRAM, bytes(u32(77))),
  ...[0, 1, 3, 4, 5, 6, 7, 8, 9, 12, 14, 17, 18, 20, 21, 22, 55].map((tag) =>
    native(labels.TOKEN_PROGRAM, bytes(u8(tag), u64(2_500_000))),
  ),
  native(labels.TOKEN_2022_PROGRAM, bytes(u8(12), u64(1), u8(6))),
  native(labels.ASSOCIATED_TOKEN_PROGRAM, bytes()),
  native(labels.ASSOCIATED_TOKEN_PROGRAM, bytes(u8(1))),
  native(labels.ASSOCIATED_TOKEN_PROGRAM, bytes(u8(2))),
  native(labels.COMPUTE_BUDGET_PROGRAM, bytes(u8(2), u32(400_000))),
  native(labels.COMPUTE_BUDGET_PROGRAM, bytes(u8(3), u64(25_000))),
  native(labels.COMPUTE_BUDGET_PROGRAM, bytes(u8(4), u32(1))),
  native(address(99), bytes(u8(1))),
];

const keys = (data: Uint8Array): FakeInstruction => ({
  program: PQ_PROGRAM,
  accounts: some(2),
  data,
});

export const KEY_INSTRUCTIONS: readonly FakeInstruction[] = [
  keys(bytes(u8(0), u8(1), filled(1312, 3))),
  keys(bytes(u8(1), u8(1), key(4))),
  keys(bytes(u8(1), u8(0), key(4))),
  keys(bytes(u8(2), u8(2), key(4), filled(10, 1))),
  keys(bytes(u8(3), u8(1), key(11), key(5), filled(2420, 6))),
  keys(bytes(u8(9), ascii("x"))),
];
