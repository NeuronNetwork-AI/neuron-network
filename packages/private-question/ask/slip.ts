import * as z from "zod/mini";
import { fromBase64, textBytes, toBase64 } from "../bytes.ts";
import type { Bytes } from "../bytes.ts";
import type { AnswerKeys } from "../device.ts";
import type { LockedQuestion } from "../locked-question.ts";
import { lockedQuestion, parsed, readJson, readQuestion } from "../machine.ts";
import type { Turn } from "../question.ts";
import { turnsOf } from "../question.ts";

export type Slip = { readonly key: string; readonly locked: LockedQuestion; readonly sent: Bytes; readonly answerKeys: AnswerKeys };

const bytes = z.pipe(z.base64(), z.transform(fromBase64));
const slip = z.object({
  key: z.string(),
  locked: lockedQuestion,
  sent: bytes,
  answerKeys: z.pipe(z.array(z.tuple([z.string(), bytes])), z.transform((keys) => new Map(keys))),
});

export function writeSlip({ key, locked, sent, answerKeys }: Slip): Bytes {
  const keys = [...answerKeys].map(([machine, answerKey]) => [machine, toBase64(answerKey)]);
  return textBytes(JSON.stringify({ key, locked, sent: toBase64(sent), answerKeys: keys }));
}

export const readSlip = (content: Bytes): Slip => parsed(slip, readJson(content));

export function talkIn({ sent }: Slip): { readonly before: readonly Turn[]; readonly question: string } {
  const said = turnsOf(readQuestion(sent)).filter(({ from }) => from !== "system");
  return { before: said.slice(0, -1), question: said.at(-1)?.text ?? "" };
}
