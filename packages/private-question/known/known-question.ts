import * as z from "zod/mini";
import { fromBase64, textBytes, toBase64 } from "../bytes.ts";
import { readQuestion } from "../machine.ts";
import type { PrivateQuestion } from "../question.ts";
import { writeQuestion } from "../question.ts";
import type { WholeAnswer } from "../receipt/index.ts";

const WORK_BYTES = 32;

export type KnownQuestion = { readonly question: PrivateQuestion; readonly answer: WholeAnswer };

const bytes = z.pipe(z.base64(), z.transform(fromBase64));
const answer = z.object({
  words: bytes,
  ending: z.enum(["stopped", "finished", "longest"]),
  work: bytes.check(z.refine(({ length }) => length === WORK_BYTES)),
});
const written = z.object({ question: z.unknown(), answer });

export function writeKnown({ question, answer: { words, ending, work } }: KnownQuestion): string {
  const asked: unknown = JSON.parse(new TextDecoder().decode(writeQuestion(question)));
  return JSON.stringify({ question: asked, answer: { words: toBase64(words), ending, work: toBase64(work) } });
}

export function readKnown(line: string): KnownQuestion {
  const known = written.parse(JSON.parse(line));
  return { question: readQuestion(textBytes(JSON.stringify(known.question))), answer: known.answer };
}
