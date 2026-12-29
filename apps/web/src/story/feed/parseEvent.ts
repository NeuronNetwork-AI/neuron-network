import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import type { JsonRecord } from "../../server/records.ts";
import type { FeedEvent } from "./events.ts";
import { parseCastChange, parseCastSeed, parseReader } from "./parseCast.ts";
import { parseAskRules, parseGuestRules, parseModel } from "./parseExtras.ts";
import { TURN_PARSERS } from "./parseTurns.ts";
import { countOrNull, listOf, textOrNull } from "./parseValues.ts";

type Parser = (event: JsonRecord) => FeedEvent | null;

function hello(event: JsonRecord): FeedEvent | null {
  const model = parseModel(event["model"]);
  if (!model || !Array.isArray(event["cast"])) return null;
  return {
    type: "hello",
    model,
    run: textOrNull(event["run"]),
    isResume: Boolean(event["resume"]),
    chain: countOrNull(event["chain"]),
    cast: listOf(event["cast"], parseCastSeed),
    asks: parseAskRules(event["asks"]),
    takesPicks: Boolean(event["picks"]),
    guests: parseGuestRules(event["guests"]),
    readers: listOf(event["readers"], parseReader),
  };
}

function chain(event: JsonRecord): FeedEvent | null {
  const model = parseModel(event["model"]);
  if (!model) return null;
  return {
    type: "chain",
    model,
    chain: countOrNull(event["chain"]),
    isUpdate: event["reason"] === "update",
    isKept: Boolean(event["kept"]),
    cast: listOf(event["cast"], parseCastSeed),
  };
}

const PARSERS: Readonly<Record<string, Parser>> = {
  hello,
  chain,
  cast: (event) => ({ type: "cast", cast: listOf(event["cast"], parseCastChange) }),
  readers: (event) => ({ type: "readers", readers: listOf(event["readers"], parseReader) }),
  chapter: ({ chapter, opening }) =>
    isCount(chapter) ? { type: "chapter", chapter, opening: textOrNull(opening) } : null,
  pause: () => ({ type: "pause" }),
};

export function parseFeedEvent(value: unknown): FeedEvent | null {
  if (!isRecord(value) || !isText(value["type"])) return null;
  const { type, n } = value;
  const turnParser = Object.hasOwn(TURN_PARSERS, type) ? TURN_PARSERS[type] : undefined;
  if (turnParser) return isCount(n) ? turnParser(value, n) : null;
  const parser = Object.hasOwn(PARSERS, type) ? PARSERS[type] : undefined;
  return parser ? parser(value) : { type: "other" };
}

export function parseFeedMessage(data: unknown): FeedEvent | null {
  if (!isText(data)) return null;
  try {
    return parseFeedEvent(JSON.parse(data));
  } catch {
    return null;
  }
}
