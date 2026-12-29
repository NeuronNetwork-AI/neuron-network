import type {
  ShownVerdict,
  SignatureVerdict,
} from "../../../../../packages/private-question/receipt/index.ts";
import type { Turn } from "../../../../../packages/private-question/index.ts";

export type Words = { readonly turns: readonly Turn[] | null; readonly answer: string };
export type Finding =
  | { readonly found: "unreadable" }
  | { readonly found: "wrong"; readonly why: string }
  | {
      readonly found: "signed";
      readonly machines: readonly [string, string];
      readonly model: string;
      readonly at: number;
      readonly words: Words | null;
    };

const LARGEST_FILE = 8_000_000;

const WRONG_SIGNATURES: Readonly<Record<Exclude<SignatureVerdict, "good">, string>> = {
  "one-machine-twice": "It names one machine twice. An answer needs two.",
  "wrong-signature": "The machines it names didn't sign this. Something in it was changed.",
};
const WRONG_WORDS: Readonly<Record<Exclude<ShownVerdict, "good">, string>> = {
  "another-question": "The question in this file isn't the one the machines signed.",
  "another-answer": "The answer in this file isn't the one the machines signed.",
  "another-model": "The machines signed for another model than the question asked for.",
};

const wrong = (why: string): Finding => ({ found: "wrong", why });

async function checkText(text: string): Promise<Finding> {
  const { checkShown, checkSignatures, readEither, readQuestion } =
    await import("../../../../../packages/private-question/receipt/index.ts");
  const saved = readEither(text);
  const signed = await checkSignatures(saved);
  if (signed !== "good") return wrong(WRONG_SIGNATURES[signed]);
  const { machines, model, at } = saved.receipt;
  if (!("sent" in saved)) return { found: "signed", machines, model, at, words: null };
  const shown = await checkShown(saved);
  if (shown !== "good") return wrong(WRONG_WORDS[shown]);
  const { conversation } = readQuestion(saved.sent);
  const turns = conversation.kind === "text" ? conversation.turns : null;
  const answer = new TextDecoder().decode(saved.answer.words);
  return { found: "signed", machines, model, at, words: { turns, answer } };
}

export async function checkFile(file: File): Promise<Finding> {
  if (file.size > LARGEST_FILE) return { found: "unreadable" };
  const text = await file.text();
  return checkText(text).catch(() => ({ found: "unreadable" }));
}
