import { expect, test } from "vite-plus/test";
import { LANE, LLM_DEVNET } from "./programs/labels.ts";
import { readBlock } from "./reads/block.ts";
import { address, bytes, u16, u32, u64, u8 } from "./testing/bytes.ts";
import { LANE_INSTRUCTIONS, LLM_INSTRUCTIONS } from "./testing/instructions.ts";
import { openOldPage, textsOf } from "./testing/oldPage.ts";
import { readingOf } from "./testing/reading.ts";
import { transaction } from "./testing/transactions.ts";
import type { FakeInstruction } from "./testing/transactions.ts";
import { foldRows } from "./words/foldRows.ts";
import { textOf } from "./words/parts.ts";

const logged = (...messages: string[]) => [
  `Program ${LLM_DEVNET} invoke [1]`,
  ...messages.map((message) => `Program log: ${message}`),
  `Program ${LLM_DEVNET} success`,
];
const step: FakeInstruction = {
  program: LLM_DEVNET,
  accounts: [address(11), address(12)],
  data: bytes(u8(4), u16(1), u32(0)),
};
const steps = [
  logged(" Once  upon", " a time", "units 6 tokens 2 pos 9 done 0"),
  logged("units 6 tokens 1 pos 9 done 0"),
  logged("units 0 tokens 0 pos 9 done 1"),
  logged("units 6 tokens 0 pos 9 done 0"),
].map((logs) => transaction({ instructions: [step], logs }));

const one = (instruction: FakeInstruction, err?: unknown) =>
  transaction({ instructions: [instruction], err });

async function bothWays(block: object) {
  const script = { methods: { getBlock: block } };
  const view = await openOldPage(script, "#/block/9");
  const rows = textsOf(view, '.ex-section table td[data-label="What it did"]');
  const old = { sentence: textsOf(view, ".summary__text")[0], rows };
  const report = await readBlock(await readingOf(script), "9");
  const now = {
    sentence: textOf(report.sentence),
    rows: foldRows(report.rows, ({ described, speaker, failure }) => [
      described,
      speaker,
      Boolean(failure),
    ]).map(
      ({ row: { described, failure } }) =>
        `${described.kind}${failure ? "Failed " : ""}${textOf(described.parts)}`,
    ),
  };
  return { old, now };
}

const blockOf = (transactions: object[], neuron?: object) => ({
  blockTime: null,
  blockhash: "h",
  previousBlockhash: "p",
  parentSlot: 8,
  transactions,
  neuron,
});

test("describes what every language model transaction did as the old page does", async () => {
  const each = LLM_INSTRUCTIONS.map((instruction) => one(instruction));
  const other = one({ program: address(99) });
  const failed = one({ program: LLM_DEVNET, data: bytes(u8(2)) }, { InstructionError: 1 });

  const { old, now } = await bothWays(blockOf([...each, ...steps, other, failed]));

  expect(old.rows.length).toBeGreaterThan(18);
  expect(now).toEqual(old);
});

test("describes what every model lane transaction did as the old page does", async () => {
  const each = LANE_INSTRUCTIONS.map((instruction) => one(instruction));

  const { old, now } = await bothWays(blockOf(each, { laneRoot: "r" }));

  expect(old.rows).toHaveLength(9);
  expect(now).toEqual(old);
});

const ask: FakeInstruction = {
  program: LANE,
  accounts: [address(11)],
  data: bytes(u8(2), u32(50), u64(1)),
};
const answer = (text: string) => ({
  conversation: address(11),
  requestSlot: 8,
  tokens: [1, 2],
  text,
  ended: "turn",
});

const blocks: [string, object][] = [
  ["an empty block", blockOf([])],
  ["a block of other programs", blockOf([one({ program: address(99) })])],
  ["a block of steps and others", blockOf([...steps, one({ program: address(99) })])],
  ["a block of quiet steps", blockOf(steps.slice(3))],
  ["a block that starts a turn", blockOf(LLM_INSTRUCTIONS.slice(3, 4).map((ix) => one(ix)))],
  ["a block with one question", blockOf([one(ask)], { laneRoot: "r" })],
  ["a block with two questions", blockOf([one(ask), one(ask)], { laneRoot: "r" })],
  ["a block with one answer", blockOf([], { laneRoot: "r", answers: [answer("Hello<|im_end|>")] })],
  [
    "a block with two answers and another transaction",
    blockOf([one({ program: address(99) })], {
      laneRoot: "r",
      answers: [answer('"Yes," she said.'), answer("No")],
    }),
  ],
];

test.each(blocks)("sums up %s as the old page does", async (_, block) => {
  const { old, now } = await bothWays(block);

  expect(now).toEqual(old);
});
