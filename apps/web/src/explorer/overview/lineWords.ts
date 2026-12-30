import type { Turn } from "../live/parseTurn.ts";
import { muted, plain, quote, said } from "../words/parts.ts";
import type { Sentence } from "../words/parts.ts";
import type { Spotted } from "./blocks.ts";

export function sayLine({ who, line }: Turn, most: number): Sentence {
  if (who !== "narrator") return quote(line, most);
  return [said(line.length > most ? `${line.slice(0, most)}…` : line)];
}

export type BlockWork =
  | { readonly kind: "words"; readonly parts: Sentence }
  | { readonly kind: "now"; readonly words: string };

const words = (...parts: Sentence): BlockWork => ({ kind: "words", parts });

function answerWork(turn: Turn | undefined): BlockWork {
  if (!turn) return words(plain("An answer, written into this block by the chain"));
  const lead = plain(`${turn.name}'s line, written into this block by the chain: `);
  return words(lead, ...sayLine(turn, 70));
}

export function blockWork(spot: Spotted, lane: boolean, writer: string | undefined): BlockWork {
  const { block, size, turn, isNow } = spot;
  if (size === 0) return words(muted("No transactions. The pause between lines."));
  if (lane && block.answers > 0 && block.transactions === 0) return answerWork(turn);
  if (lane && turn && block.slot === turn.slots?.[0]) {
    return words(plain(`The question for ${turn.name}'s line`));
  }
  if (turn) return words(plain(`${turn.name}'s line `), ...sayLine(turn, 70));
  if (isNow) {
    return { kind: "now", words: writer ? `${writer} is writing` : "A new line is starting" };
  }
  return words(muted("—"));
}
