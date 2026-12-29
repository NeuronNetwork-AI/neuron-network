import { isCount, isText, parseEach } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { allRead, listOrNone, naturalOr, parseNatural, parseText, textOr } from "../rpc/shapes.ts";
import { parseTurn } from "./parseTurn.ts";
import type { Turn } from "./parseTurn.ts";

export type CastMember = {
  readonly id: string;
  readonly name: string;
  readonly session: string | undefined;
  readonly lines: number;
  readonly linesOnChain: number | undefined;
  readonly signer: string | undefined;
};

export type Keys = { readonly from: number; readonly steps: string | undefined };

export type LiveInfo = {
  readonly chain: string;
  readonly program: string;
  readonly model: string;
  readonly parts: readonly string[];
  readonly session: string | undefined;
  readonly lane: boolean;
  readonly cacheParts: readonly string[];
  readonly cast: readonly CastMember[];
  readonly turns: readonly Turn[];
  readonly now: { readonly who: string; readonly n: number } | "unsaid";
  readonly keys: Keys | "none";
  readonly turnsOnChain: number | undefined;
};

function parseMember(member: unknown): CastMember | null {
  if (!isRecord(member)) return null;
  const shape = {
    id: parseText(member["id"]),
    name: parseText(member["name"]),
    session: textOr(member["session"], undefined),
    lines: naturalOr(member["lines"], 0),
    linesOnChain: naturalOr(member["linesOnChain"], undefined),
    signer: textOr(member["signer"], undefined),
  };
  return allRead(shape) ? shape : null;
}

function parseKeys(keys: unknown): Keys | "none" | null {
  if (!keys) return "none";
  if (!isRecord(keys)) return null;
  const shape = { from: naturalOr(keys["from"], 0), steps: textOr(keys["steps"], undefined) };
  return allRead(shape) ? shape : null;
}

function parseNow(now: unknown): LiveInfo["now"] | null {
  if (!isRecord(now)) return "unsaid";
  const shape = { who: textOr(now["who"], ""), n: naturalOr(now["n"], 0) };
  return allRead(shape) ? shape : null;
}

function chainName(chain: unknown): string | null {
  return isText(chain) || isCount(chain) ? String(chain) : null;
}

export function parseInfo(info: unknown): LiveInfo | null {
  if (!isRecord(info)) return null;
  const shape = {
    chain: chainName(info["chain"]),
    program: parseText(info["program"]),
    model: parseText(info["model"]),
    parts: listOrNone(info["parts"], parseText),
    session: textOr(info["session"], undefined),
    lane: Boolean(info["lane"]),
    cacheParts: listOrNone(info["cacheParts"], parseText),
    cast: parseEach(info["cast"], parseMember),
    turns: parseEach(info["turns"], parseTurn),
    now: parseNow(info["now"]),
    keys: parseKeys(info["keys"]),
    turnsOnChain:
      info["turnsOnChain"] === undefined ? undefined : parseNatural(info["turnsOnChain"]),
  };
  return allRead(shape) ? shape : null;
}
