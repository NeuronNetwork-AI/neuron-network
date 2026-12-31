import { expect, test } from "vite-plus/test";
import { instructionsOf } from "./decode/transactionInstructions.ts";
import type { Instruction } from "./decode/instructionShape.ts";
import { shortened } from "./format/numbers.ts";
import { fieldName } from "./programs/fieldNames.ts";
import type { Directory } from "./programs/labels.ts";
import { parseTransaction } from "./rpc/parseTransaction.ts";
import { address, bytes } from "./testing/bytes.ts";
import { fromHex, idlOf, sampleFields, SHOWN } from "./testing/idlData.ts";
import * as sent from "./testing/instructions.ts";
import { openOldPage } from "./testing/oldPage.ts";
import { readingOf } from "./testing/reading.ts";
import { pairs } from "./testing/shownText.ts";
import { SIGNATURE, transaction } from "./testing/transactions.ts";
import type { FakeInstruction } from "./testing/transactions.ts";
import { shownArgs } from "./words/shownValue.ts";

type Card = { readonly head: string; readonly rows: string[][] };

function oldCards(view: Element): Card[] {
  const folded = [...view.querySelectorAll("details")].find((each) =>
    each.querySelector("summary")?.textContent?.startsWith("Instructions"),
  );
  return [...(folded?.querySelectorAll(":scope > .ix") ?? [])].map((card) => ({
    head: card.querySelector(".ix__head")?.textContent ?? "",
    rows: [...card.querySelectorAll(":scope > dl > dt")].map((label) => [
      label.textContent ?? "",
      label.nextElementSibling?.textContent ?? "",
    ]),
  }));
}

function accountRows({ accounts, event }: Instruction, directory: Directory): string[][] {
  if (event) return [];
  return accounts.map(({ key, name }, i) => [
    name ? fieldName(name) : `Account ${i + 1}`,
    directory.label(key) || shortened(key),
  ]);
}

function newCard(instruction: Instruction, directory: Directory): Card {
  const { name, label, plain, args, event } = instruction;
  const context = { directory };
  const eventRows = event
    ? [["Event", event.name], ...pairs(shownArgs(event.fields, context))]
    : [];
  return {
    head: `${name} ${label}${plain ? ` ${plain}` : ""}`,
    rows: [
      ...pairs(shownArgs(args, context)),
      ...eventRows,
      ...accountRows(instruction, directory),
    ],
  };
}

async function cardsBothWays(instructions: readonly FakeInstruction[]) {
  const sentTransaction = transaction({ instructions });
  const script = { methods: { getTransaction: sentTransaction } };
  const old = oldCards(await openOldPage(script, `#/tx/${SIGNATURE}`));
  const reading = await readingOf(script);
  const parsed = parseTransaction(sentTransaction);
  if (!parsed) throw new Error("the fake transaction cannot be read");
  const now = instructionsOf(parsed, reading.known).map((each) =>
    newCard(each, reading.known.directory),
  );
  return { old, now };
}

const groups: [string, readonly FakeInstruction[]][] = [
  ["the language model program's", sent.LLM_INSTRUCTIONS],
  ["the model lane's", sent.LANE_INSTRUCTIONS],
  ["the built-in programs'", sent.NATIVE_INSTRUCTIONS],
  ["the post-quantum keys program's", sent.KEY_INSTRUCTIONS],
];

test.each(groups)("shows %s instructions as the old page does", async (_, instructions) => {
  const { old, now } = await cardsBothWays(instructions);

  expect(old).toHaveLength(instructions.length);
  expect(now).toEqual(old);
});

test.each(SHOWN)("shows every %s instruction as the old page does", async (program) => {
  const idl = idlOf(program);
  const instructions = [...idl.instructions].map(([tag, shape]) => ({
    program: idl.address,
    accounts: shape.accountNames.map((_, i) => address(20 + i)),
    data: bytes(fromHex(tag), sampleFields(shape.args, idl)),
  }));

  const { old, now } = await cardsBothWays(instructions);

  expect(old).toHaveLength(instructions.length);
  expect(now).toEqual(old);
});
