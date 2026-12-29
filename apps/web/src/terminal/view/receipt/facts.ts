import { shortAddress } from "../../../wallet/address.ts";
import type { Reply } from "../../conversation/reply.ts";
import { formatted, plural, seconds } from "../../words.ts";

export type Step = {
  readonly title: string;
  readonly words: string;
  readonly seeTx: string | null;
};

export type Blocks = {
  readonly first: number | undefined;
  readonly words: string;
  readonly label: "Block" | "Blocks";
  readonly title: string;
};

export const isWrittenByNode = (reply: Reply) => reply.answerSlot !== undefined;

export function blocksOf({ slots }: Reply): Blocks | null {
  if (!slots) return null;
  const [first, last] = slots;
  if (first === last) {
    const words = formatted(first);
    return { first, words, label: "Block", title: `In block ${words}` };
  }
  const words = `${formatted(first)} to ${formatted(last)}`;
  return { first, words, label: "Blocks", title: `In blocks ${words}` };
}

function writtenSteps(reply: Reply, name: string): Step[] {
  const pieces = plural(reply.tokens, "word piece");
  const step = (title: string, words: string) => ({ title, words, seeTx: null });
  if (isWrittenByNode(reply)) {
    const node = `A node of Neuron Network ran ${name} on your message and wrote ${pieces} in ${seconds(reply.ms)} s.`;
    return [
      step("A node wrote the reply", node),
      step(
        `Recorded in block ${formatted(reply.answerSlot)}`,
        "The reply was added to the conversation there.",
      ),
    ];
  }
  const chose = `${name} chose each of its ${pieces} on chain, in ${plural(reply.steps, "transaction")}.`;
  const blocks = blocksOf(reply);
  const chain = step("The chain wrote the reply", chose);
  return blocks ? [chain, step(blocks.title, "")] : [chain];
}

export function stepsOf(reply: Reply, name: string): Step[] {
  const sent = {
    title: "Your message went on chain",
    words: "The terminal sent it for you, in one transaction.",
    seeTx: reply.promptTx || null,
  };
  return [sent, ...writtenSteps(reply, name)];
}

export function placeOf(reply: Reply): string | null {
  if (isWrittenByNode(reply)) return `block/${reply.answerSlot}`;
  if (reply.promptTx) return `tx/${reply.promptTx}`;
  const blocks = blocksOf(reply);
  return blocks ? `block/${blocks.first}` : null;
}

export type Row = {
  readonly term: string;
  readonly words: string;
  readonly hash: string | null;
};

const plain = (term: string, words: string): Row => ({ term, words, hash: null });

const linked = (term: string, id: string, path: string): Row => ({
  term,
  words: shortAddress(id),
  hash: `${path}/${id}`,
});

function blockRow(reply: Reply): Row | null {
  const { answerSlot } = reply;
  if (isWrittenByNode(reply)) {
    return { term: "Block", words: formatted(answerSlot), hash: `block/${answerSlot}` };
  }
  const blocks = blocksOf(reply);
  if (!blocks) return null;
  return { term: blocks.label, words: blocks.words, hash: `block/${blocks.first}` };
}

export function rowsOf(reply: Reply, name: string): Row[] {
  const { promptTx, session, tokens, steps, ms } = reply;
  const sessionTerm = isWrittenByNode(reply) ? "Conversation" : "Session";
  const rows = [
    plain("Model", name),
    promptTx ? linked("Your message", promptTx, "tx") : null,
    blockRow(reply),
    session ? linked(sessionTerm, session, "address") : null,
    plain("Word pieces", formatted(tokens)),
    plain("Transactions", formatted(steps)),
    plain("Time", `${seconds(ms)} s`),
  ];
  return rows.filter((row) => row !== null);
}
