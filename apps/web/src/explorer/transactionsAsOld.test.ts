import { expect, test } from "vite-plus/test";
import { PQ_PROGRAM } from "./programs/labels.ts";
import { readTransaction } from "./reads/transaction.ts";
import { address, base58, bytes } from "./testing/bytes.ts";
import { KEY_INSTRUCTIONS, LANE_INSTRUCTIONS, LLM_INSTRUCTIONS } from "./testing/instructions.ts";
import { openOldPage, textsOf } from "./testing/oldPage.ts";
import { readingOf } from "./testing/reading.ts";
import { SIGNATURE, transaction } from "./testing/transactions.ts";
import type { FakeInstruction } from "./testing/transactions.ts";
import { textOf } from "./words/parts.ts";

async function bothWays(sent: object) {
  const script = { methods: { getTransaction: sent } };
  const view = await openOldPage(script, `#/tx/${SIGNATURE}`);
  const old = {
    sentence: textsOf(view, ".summary__text")[0],
    roles: textsOf(view, 'td[data-label="Role"]'),
  };
  const report = await readTransaction(await readingOf(script), SIGNATURE);
  const now = {
    sentence: textOf(report.sentence),
    roles: report.accounts.map((row) => row.role),
  };
  return { old, now };
}

const every = [...LLM_INSTRUCTIONS, ...LANE_INSTRUCTIONS, ...KEY_INSTRUCTIONS].map(
  (instruction) => [base58(instruction.data ?? bytes()).slice(0, 16), instruction] as const,
);

test.each(every)("opens a transaction of %s as the old page does", async (_, instruction) => {
  const { old, now } = await bothWays(transaction({ instructions: [instruction] }));

  expect(now).toEqual(old);
});

const stepLogs = (program: string, done: number, tokens: number) => [
  `Program ${program} invoke [1]`,
  ...(tokens ? ["Program log:  so it went"] : []),
  `Program log: units 1 tokens ${tokens} pos 1 done ${done}`,
  `Program ${program} success`,
];
const step = LLM_INSTRUCTIONS[5];
const attest = KEY_INSTRUCTIONS[4];
const signed = (failed: boolean, instructions: FakeInstruction[]) =>
  transaction({ instructions, signer: address(11), err: failed ? "Nope" : null });

function outcomes(): [string, object][] {
  if (!step || !attest) throw new Error("the fake instructions are missing");
  const wrote = (done: number, tokens: number) =>
    transaction({ instructions: [step], logs: stepLogs(step.program, done, tokens) });
  return [
    ["a step that wrote", wrote(0, 3)],
    ["a step that ended the story", wrote(1, 3)],
    ["a step that filled the session", wrote(2, 3)],
    ["a step with nothing left", wrote(1, 0)],
    ["a signature of two kinds", signed(false, [{ program: address(99) }, attest])],
    ["a failed transaction", signed(true, [{ program: address(99) }, attest])],
    ["a plain transaction", signed(false, [{ program: address(99) }, { program: PQ_PROGRAM }])],
  ];
}

test.each(outcomes())("opens %s as the old page does", async (_, sent) => {
  const { old, now } = await bothWays(sent);

  expect(now).toEqual(old);
});
