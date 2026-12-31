import { isRecord } from "../../server/records.ts";
import type { JsonRecord } from "../../server/records.ts";

export type CastMember = { readonly id: string; readonly name: string; readonly color: string };

export type Turn = { readonly n: number; readonly who: string };

export type FeedEvent =
  | {
      readonly type: "hello";
      readonly run: unknown;
      readonly isResumed: boolean;
      readonly takesCharacters: boolean;
      readonly cast: readonly CastMember[];
    }
  | (Turn & { readonly type: "turn"; readonly kind: string; readonly name: string })
  | { readonly type: "text"; readonly n: number; readonly text: string }
  | { readonly type: "retry" | "drop"; readonly n: number }
  | (Turn & {
      readonly type: "end";
      readonly name: string;
      readonly line: string;
      readonly slots: readonly [number, number] | null;
    })
  | { readonly type: "other" };

const textIn = (value: unknown): string => (typeof value === "string" ? value : "");

const numberIn = (value: unknown): number => (typeof value === "number" ? value : Number.NaN);

function castIn(value: unknown): CastMember[] {
  const members: unknown[] = Array.isArray(value) ? value : [];
  return members.filter(isRecord).map((member) => ({
    id: textIn(member["id"]),
    name: textIn(member["name"]),
    color: textIn(member["color"]),
  }));
}

function slotsIn(value: unknown): readonly [number, number] | null {
  if (!Array.isArray(value)) return null;
  const [first, last]: unknown[] = value;
  return typeof first === "number" && typeof last === "number" ? [first, last] : null;
}

function helloIn(event: JsonRecord): FeedEvent {
  return {
    type: "hello",
    run: event["run"],
    isResumed: Boolean(event["resume"]),
    takesCharacters: Boolean(event["guests"]),
    cast: castIn(event["cast"]),
  };
}

function turnEventIn(event: JsonRecord): FeedEvent {
  const n = numberIn(event["n"]);
  const who = textIn(event["who"]);
  const name = textIn(event["name"]);
  switch (event["type"]) {
    case "turn":
      return { type: "turn", n, who, name, kind: textIn(event["kind"]) };
    case "text":
      return { type: "text", n, text: textIn(event["text"]) };
    case "retry":
      return { type: "retry", n };
    case "pass":
    case "skip":
      return { type: "drop", n };
    case "end":
      return {
        type: "end",
        n,
        who,
        name,
        line: textIn(event["line"]),
        slots: slotsIn(event["slots"]),
      };
    default:
      return { type: "other" };
  }
}

export function parseFeedEvent(data: string): FeedEvent | null {
  let event: unknown;
  try {
    event = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isRecord(event)) return { type: "other" };
  return event["type"] === "hello" ? helloIn(event) : turnEventIn(event);
}
