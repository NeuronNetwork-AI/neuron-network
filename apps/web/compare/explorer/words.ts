import { address } from "../../src/explorer/testing/bytes.ts";
import { modelData } from "../../src/explorer/testing/fakeAccounts.ts";
import { LLM_DEVNET } from "../../src/explorer/programs/labels.ts";

export const NOW = 1_798_027_200;
export const HEAD = 1000;

export const MODEL = address(42);
export const SESSION = address(41);
export const CONVERSATION = address(43);
export const SERVER = address(44);
export const LILY_KEY = address(45);
export const LILY_SESSION = address(46);
export const BEN_SESSION = address(47);

export const PIECES = ["user\n", "<s>", ' "Hello friend."', "<|im_end|>"];

export const modelAccount = { owner: LLM_DEVNET, data: modelData(PIECES) };

export const timeOf = (slot: number) => NOW - Math.round((HEAD - slot) / 2);

export const signature = (tag: number) =>
  `${"123456789ABCDEFGH"[tag % 17]}${"5K".repeat(43)}${(tag % 8) + 1}`;
