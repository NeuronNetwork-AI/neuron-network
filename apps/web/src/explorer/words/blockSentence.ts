import { num, plural } from "../format/numbers.ts";
import type { Answer } from "../rpc/parseAnswer.ts";
import { chatQuestion } from "../story/chat.ts";
import { answerText, sayAnswer, stop } from "./answers.ts";
import type { PromptOf } from "./describeLane.ts";
import { blockPart, joined, plain, quote, said } from "./parts.ts";
import type { Part, Sentence } from "./parts.ts";
import type { Summary } from "./describe.ts";

export type BlockFacts = {
  readonly slot: number;
  readonly transactions: readonly Summary[];
  readonly answers: readonly Answer[];
  readonly hasLane: boolean;
  readonly turn: { readonly name: string; readonly answerSlot: number | undefined } | undefined;
  readonly speaker: string | undefined;
  readonly onLive: boolean;
  readonly storyConversation: string | undefined;
  readonly promptOf: PromptOf;
};

function emptyWords(onLive: boolean): Sentence {
  const words = onLive
    ? "This block is empty. On Neuron Network that's the pause between two lines."
    : "This block has no transactions.";
  return [plain(words)];
}

function askedSentences({ transactions, turn, slot, promptOf }: BlockFacts): Sentence[] {
  const asks = transactions.flatMap(({ instruction }) =>
    instruction?.lane && instruction.name === "Ask" ? [instruction] : [],
  );
  const [first] = asks;
  if (!first) return [];
  if (asks.length > 1) {
    const words = `The model was asked ${num(asks.length)} questions. The chain writes their answers into later blocks.`;
    return [[plain(words)]];
  }
  const question = chatQuestion(promptOf(first));
  const lead = question
    ? [plain("The model was asked "), said(`“${question}”`), plain(stop(question))]
    : [plain("The model was asked a question.")];
  const answerSlot = turn?.answerSlot;
  const later =
    answerSlot !== undefined && answerSlot > slot
      ? [plain("block "), blockPart(answerSlot)]
      : [plain("a later block")];
  return [[...lead, plain(" The chain writes its answer into "), ...later, plain(".")]];
}

function answeredSentences({ answers, turn, storyConversation }: BlockFacts): Sentence[] {
  const [answer] = answers;
  if (!answer) return [];
  if (answers.length > 1) {
    const words = `The chain wrote ${num(answers.length)} answers into this block, with no transaction.`;
    return [[plain(words)]];
  }
  const forStory = storyConversation !== undefined && answer.conversation === storyConversation;
  const line = turn ? `the answer for ${turn.name}'s line` : "the answer for the story's next line";
  const whose = forStory ? line : "an answer";
  const lead = plain(`The chain wrote ${whose} into this block, with no transaction: `);
  const text = answerText(answer);
  return [[lead, ...sayAnswer(text), plain(stop(text))]];
}

function laneWords(facts: BlockFacts): Sentence {
  const others = facts.transactions.filter(({ instruction }) => !instruction?.lane).length;
  const rest = others ? [[plain(`${plural(others, "other transaction")} too.`)]] : [];
  return joined([...askedSentences(facts), ...answeredSentences(facts), ...rest], " ");
}

function writtenSentences({ transactions, speaker }: BlockFacts): Sentence[] {
  const written = transactions.map((each) => each.said?.text ?? "").join("");
  const prompted = transactions.some((each) => each.instruction?.name === "StartSession");
  const sentences: Part[][] = [];
  if (speaker) sentences.push([plain(`${speaker}'s turn.`)]);
  if (prompted) {
    sentences.push([plain(`${speaker ?? "Someone"} sent the story so far to the model.`)]);
  }
  if (written.trim()) {
    sentences.push([plain("The model wrote "), ...quote(written, 300), plain(".")]);
  } else if (!prompted) {
    const quiet = "The model worked through its layers. No new words came out in this block.";
    sentences.push([plain(quiet)]);
  }
  return sentences;
}

export function blockSentence(facts: BlockFacts): Sentence {
  const { transactions, answers, hasLane, onLive } = facts;
  if (transactions.length === 0 && answers.length === 0) return emptyWords(onLive);
  const touchesLane = answers.length > 0 || transactions.some((each) => each.instruction?.lane);
  if (hasLane && touchesLane) return laneWords(facts);
  const fromModel = transactions.filter((each) => each.instruction).length;
  if (fromModel === 0) {
    const count = plural(transactions.length, "transaction");
    return [plain(`${count}, none of them from the language model.`)];
  }
  const sentences = writtenSentences(facts);
  if (fromModel < transactions.length) {
    const some = plural(fromModel, "of its transactions", "of its transactions");
    sentences.push([plain(`${some} came from the language model.`)]);
  }
  return joined(sentences, " ");
}
