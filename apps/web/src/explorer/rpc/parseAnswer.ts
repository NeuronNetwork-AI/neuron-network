import { parseEach } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { allRead, parseNatural, parseText, textOr } from "./shapes.ts";

export type Answer = {
  readonly conversation: string;
  readonly requestSlot: number;
  readonly tokens: readonly number[];
  readonly text: string | undefined;
  readonly ended: string | undefined;
};

export function parseAnswer(answer: unknown): Answer | null {
  if (!isRecord(answer)) return null;
  const shape = {
    conversation: parseText(answer["conversation"]),
    requestSlot: parseNatural(answer["requestSlot"]),
    tokens: parseEach(answer["tokens"], parseNatural),
    text: textOr(answer["text"], undefined),
    ended: textOr(answer["ended"], undefined),
  };
  return allRead(shape) ? shape : null;
}
