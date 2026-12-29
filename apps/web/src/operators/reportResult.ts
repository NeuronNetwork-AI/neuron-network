import { counted } from "../words/counted.ts";
import type { Checker, Fault } from "./checker.ts";
import { grouped } from "./wording.ts";

export type ResultKind = "same" | "differs" | "joining" | "reconnecting" | "unable" | "none";

export type Result = {
  readonly text: string;
  readonly kind: ResultKind;
  readonly block: number;
  readonly note: string | null;
};

type Judged = Pick<Checker, "verdict" | "disagrees" | "agrees" | "fault" | "slot">;

const FAULTS = new Map([
  ["model-file", "it can't read the model's file"],
  ["model-refused", "the model's file doesn't load"],
  ["no-card", "no card could start the model"],
  ["engine", "the model stopped with an error"],
]);
const OTHER_FAULT = "something is wrong on that machine";

const UNCONFIRMED = { kind: "differs", note: "not confirmed" } as const;

function othersResult({ verdict }: Judged): Result | null {
  if (verdict?.kind === "odd") {
    const note = `${counted(verdict.agree, "other node")} got ours`;
    return { text: "Odd one out", kind: "differs", block: verdict.slot, note };
  }
  if (verdict?.kind !== "shared") return null;
  const note = "other nodes say so too";
  return { text: "Says it differs", kind: "differs", block: verdict.slot, note };
}

function faultResult({ slot, reason }: Fault): Result {
  const note = FAULTS.get(reason) ?? OTHER_FAULT;
  return { text: "Can't check here", kind: "unable", block: slot, note };
}

function ownResult({ disagrees, agrees, fault, slot }: Judged): Result {
  if (disagrees !== null) return { ...UNCONFIRMED, text: "Says it differs", block: disagrees };
  if (agrees === false) return { ...UNCONFIRMED, text: "Not the same as ours", block: slot };
  if (fault) return faultResult(fault);
  if (agrees === true) return { text: "Same as ours", kind: "same", block: slot, note: null };
  return { text: "Not compared", kind: "none", block: slot, note: null };
}

export function resultOf(checker: Judged): Result {
  return othersResult(checker) ?? ownResult(checker);
}

export function oddText({ odd }: Pick<Checker, "odd">): string | null {
  if (odd.at.length === 0) return null;
  const blocks = odd.at.length === 1 ? "block" : "blocks";
  const where = odd.at.map(grouped).join(", ");
  return `At ${blocks} ${where}. A node is taken off the list at ${counted(odd.after, "block")}.`;
}
