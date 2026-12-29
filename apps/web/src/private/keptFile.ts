import type { Answered } from "../../../../packages/private-question/ask/index.ts";
import type { Turn } from "../../../../packages/private-question/index.ts";
import { download } from "./download.ts";
import type { KeptAnswer } from "./exchange.ts";

export type Kept = { readonly said: readonly Turn[]; readonly answers: readonly KeptAnswer[] };

const LARGEST_FILE = 45_000_000;

const keeping = () => import("../../../../packages/private-question/keep/index.ts");

export async function saveConversation(
  answers: readonly Answered[],
  passphrase: string,
): Promise<void> {
  const { keepConversation } = await keeping();
  const shown = answers.map(({ receipt, signatures, sent, answer }) => ({
    receipt,
    signatures,
    sent,
    answer,
    block: null,
  }));
  download("private-conversation.json", await keepConversation(shown, passphrase));
}

export async function openKept(file: File, passphrase: string): Promise<Kept> {
  if (file.size > LARGEST_FILE) throw new Error("This file isn't a kept conversation.");
  const { answerIn, openConversation, questionIn, saidIn } = await keeping();
  const shown = await openConversation(await file.text(), passphrase);
  const answers = shown.map((answered) => ({
    question: questionIn(answered),
    answer: answerIn(answered),
    answered,
  }));
  return { said: saidIn(shown), answers };
}
