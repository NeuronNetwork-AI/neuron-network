import type { Instruction } from "../decode/instructionShape.ts";
import { num, plural } from "../format/numbers.ts";
import { stop } from "./answers.ts";
import { blockPart, plain, quote, said } from "./parts.ts";
import type { Sentence } from "./parts.ts";
import type { TransactionFacts } from "./transactionFacts.ts";

export function lineSentence({ turn, instruction }: TransactionFacts): Sentence {
  if (!turn) return [];
  const [first, last] = turn.slots ?? [];
  const blocks =
    instruction?.lane || first === undefined || last === undefined
      ? []
      : [plain(", written in blocks "), blockPart(first), plain(" to "), blockPart(last)];
  const line = turn.who === "narrator" ? [said(turn.line)] : quote(turn.line, 300);
  return [plain(" The line it led to"), ...blocks, plain(": "), ...line];
}

function askedWords(question: string | null, { opened, prompt }: Instruction): Sentence {
  const where = opened ? " in a conversation it opened" : "";
  if (question) {
    const end = opened ? "." : stop(question);
    return [plain("asked the model "), said(`“${question}”`), plain(`${where}${end}`)];
  }
  const what = prompt ? `a question ${plural(prompt.length, "word piece")} long` : "to answer";
  return [plain(`asked the model ${what}${where}.`)];
}

export function laneAskSentence(facts: TransactionFacts, instruction: Instruction): Sentence {
  const { turn, question, answerSlot } = facts;
  const lead = turn ? `Turn ${num(turn.n)}, ${turn.name}'s line. ` : "";
  const into =
    answerSlot === undefined ? [plain("a later block")] : [plain("block "), blockPart(answerSlot)];
  return [
    plain(`${lead}This transaction `),
    ...askedWords(question, instruction),
    plain(" It doesn't run the model itself: the chain does, and writes the answer into "),
    ...into,
    plain("."),
    ...lineSentence(facts),
  ];
}
