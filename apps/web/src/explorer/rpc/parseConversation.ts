import { parseEach } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { allRead, naturalOr, parseNatural, parseText, textOr, valueOf } from "./shapes.ts";

export type Sampling = { readonly tempQ16: number; readonly minPQ16: number };

export type Conversation = {
  readonly tokens: readonly number[];
  readonly capacity: number;
  readonly status: string;
  readonly requestSlot: number | undefined;
  readonly lastAnswerSlot: number | undefined;
  readonly text: string | undefined;
  readonly model: string;
  readonly owner: string;
  readonly balance: number;
  readonly sampling: Sampling;
};

function parseSampling(sampling: unknown): Sampling | null {
  if (!isRecord(sampling)) return null;
  const shape = {
    tempQ16: parseNatural(sampling["tempQ16"]),
    minPQ16: parseNatural(sampling["minPQ16"]),
  };
  return allRead(shape) ? shape : null;
}

function requestSlot(request: unknown): number | undefined | null {
  if (request === undefined || request === null) return undefined;
  return isRecord(request) ? parseNatural(request["slot"]) : null;
}

export function parseConversation(result: unknown): Conversation | null {
  const value = valueOf(result);
  if (!isRecord(value)) return null;
  const shape = {
    tokens: parseEach(value["tokens"], parseNatural),
    capacity: parseNatural(value["capacity"]),
    status: parseText(value["status"]),
    requestSlot: requestSlot(value["request"]),
    lastAnswerSlot: naturalOr(value["lastAnswerSlot"], undefined),
    text: textOr(value["text"], undefined),
    model: parseText(value["model"]),
    owner: parseText(value["owner"]),
    balance: parseNatural(value["balance"]),
    sampling: parseSampling(value["sampling"]),
  };
  return allRead(shape) ? shape : null;
}

export function conversationOwner(result: unknown): string | null {
  const value = valueOf(result);
  return isRecord(value) ? parseText(value["owner"]) : null;
}
