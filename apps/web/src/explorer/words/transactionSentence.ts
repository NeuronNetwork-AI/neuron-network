import { num, plural, sol } from "../format/numbers.ts";
import { describeLane } from "./describeLane.ts";
import { pqChangeSentence } from "./pqChangeSentence.ts";
import { addressPart, joined, plain, quote } from "./parts.ts";
import type { Sentence } from "./parts.ts";
import { laneAskSentence, lineSentence } from "./laneAskSentence.ts";
import type { TransactionFacts } from "./transactionFacts.ts";

const turnOf = ({ speaker }: TransactionFacts) => (speaker ? `${speaker}'s turn. ` : "");

function startSentence(facts: TransactionFacts): Sentence {
  const size = plural(facts.instruction?.prompt?.length ?? 0, "word piece");
  const words = `${turnOf(facts)}${facts.speaker ?? "Someone"} sent the story so far to the model, ${size} long. The Step transactions after it run the model and write the answer.`;
  return [plain(words), ...lineSentence(facts)];
}

function wroteSentence(facts: TransactionFacts): Sentence {
  const { said: written, onDevnet } = facts;
  if (written && written.tokens > 0) {
    const words = quote(written.text, 300);
    const shown = words.length > 0 ? words : [plain(plural(written.tokens, "word piece"))];
    const ending = new Map([
      [1, " That ended the story."],
      [2, " The session reached its length limit here."],
    ]);
    return [
      plain(`${turnOf(facts)}The model wrote `),
      ...shown,
      plain(`.${ending.get(written.done) ?? ""}`),
    ];
  }
  if (written?.done) {
    const words =
      "Nothing left to write. The session had already finished, so this Step did nothing.";
    return [plain(`${turnOf(facts)}${words}`)];
  }
  const onSolana = onDevnet ? "; on Solana each word piece takes about two Steps" : "";
  const words = "The model ran part of its layers. No new word came out of this transaction";
  return [plain(`${turnOf(facts)}${words}${onSolana}.`)];
}

function stepSentence(facts: TransactionFacts): Sentence {
  const part = facts.turn ? [plain(` Part of turn ${num(facts.turn.n)}.`)] : [];
  return [...wroteSentence(facts), ...part];
}

function closedSentence(facts: TransactionFacts): Sentence {
  const { instruction, returned, directory } = facts;
  const what =
    instruction?.name === "CloseSession"
      ? "Closed a story session"
      : "Deleted an unfinished model upload";
  const to = instruction?.accounts[2]?.key;
  const back = to ? [plain(`, ${sol(returned)}, to `), addressPart(to, directory)] : [];
  return [plain(`${what} and returned its deposit`), ...back, plain(".")];
}

function otherSentence({ topLevel }: TransactionFacts): Sentence {
  const programs = [...new Set(topLevel.map((each) => each.label))].join(", ");
  const count = plural(topLevel.length, "instruction");
  return [plain(`A transaction with ${count}, using ${programs}.`)];
}

function opening(facts: TransactionFacts): Sentence {
  const { instruction } = facts;
  if (!instruction) return pqChangeSentence(facts) ?? otherSentence(facts);
  const { name, lane } = instruction;
  if (name === "StartSession") return startSentence(facts);
  if (name === "Step") return stepSentence(facts);
  if (lane && name === "Ask") return laneAskSentence(facts, instruction);
  if (lane) return [...describeLane(instruction, facts.promptOf).parts, plain(".")];
  if (name === "CloseSession" || name === "CloseModel") return closedSentence(facts);
  return [plain(`${instruction.plain || name}.`)];
}

function signedByBoth({ attestedBy, voiceNames, directory, failed }: TransactionFacts): Sentence {
  if (attestedBy.length === 0 || failed) return [];
  const names = attestedBy.map((key) => {
    const voice = voiceNames.get(key);
    return voice === undefined ? [addressPart(key, directory, true)] : [plain(voice)];
  });
  const lead = " Signed with two kinds of key each, an ordinary one and a post-quantum one, by ";
  return [plain(lead), ...joined(names, " and "), plain(".")];
}

export function transactionSentence(facts: TransactionFacts): Sentence {
  const failure = facts.failed
    ? [plain("This transaction failed, so nothing it tried to do took effect. ")]
    : [];
  return [...failure, ...opening(facts), ...signedByBoth(facts)];
}
