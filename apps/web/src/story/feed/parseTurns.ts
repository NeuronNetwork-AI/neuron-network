import { isCount, isText } from "../../server/parseFields.ts";
import type { JsonRecord } from "../../server/records.ts";
import type { FeedEvent } from "./events.ts";
import { parseAsk, parseGuest } from "./parseExtras.ts";
import { countOr, countOrNull, textOr, textOrNull } from "./parseValues.ts";

type TurnParser = (event: JsonRecord, n: number) => FeedEvent | null;

function turn(event: JsonRecord, n: number): FeedEvent | null {
  const { who, kind } = event;
  if (!isText(who)) return null;
  const guest = parseGuest(event["guest"]);
  const ask = parseAsk(event["ask"]);
  const name = textOrNull(event["name"]);
  return { type: "turn", n, who, kind: textOr(kind, ""), name, guest, ask };
}

function pass(event: JsonRecord, n: number): FeedEvent {
  const guest = parseGuest(event["guest"]);
  const ask = parseAsk(event["ask"]);
  return { type: "pass", n, who: textOr(event["who"], ""), guest, ask };
}

function slotsIn(value: unknown): readonly [number, number] | null {
  if (!Array.isArray(value)) return null;
  const [first, last]: unknown[] = value;
  return isCount(first) && isCount(last) ? [first, last] : null;
}

function end(event: JsonRecord, n: number): FeedEvent | null {
  const { line, tokens } = event;
  const slots = slotsIn(event["slots"]);
  if (!isText(line) || !isCount(tokens) || !slots) return null;
  return {
    type: "end",
    n,
    line,
    tokens,
    firstSlot: slots[0],
    lastSlot: slots[1],
    who: textOr(event["who"], ""),
    answerSlot: countOrNull(event["answerSlot"]),
    stepTxs: countOr(event["stepTxs"], 0),
    session: textOrNull(event["session"]),
    promptTx: textOr(event["promptTx"], ""),
    guest: parseGuest(event["guest"]),
    ask: parseAsk(event["ask"]),
  };
}

export const TURN_PARSERS: Readonly<Record<string, TurnParser>> = {
  turn,
  pass,
  end,
  text: ({ text }, n) => (isText(text) ? { type: "text", n, text } : null),
  retry: (_, n) => ({ type: "retry", n }),
  skip: ({ who }, n) => ({ type: "skip", n, who: textOr(who, "") }),
  work: (event, n) => ({
    type: "work",
    n,
    txs: countOr(event["txs"], 0),
    isAgain: Boolean(event["again"]),
    isReading: event["phase"] === "reading",
    isOnLane: Boolean(event["lane"]),
  }),
};
