import { lockQuestion } from "../device.ts";
import type { Accepted } from "../pair/accept.ts";
import { acceptAnswer } from "../pair/accept.ts";
import type { PrivateQuestion } from "../question.ts";
import type { Asked, SignedReceipt, WholeAnswer } from "../receipt/index.ts";
import { asMachine, asRegistryEntry } from "../registry/index.ts";
import type { Entry } from "../registry/index.ts";
import type { Way } from "../ways/straight.ts";
import { Box } from "./box.ts";
import type { FromBox } from "./box.ts";
import type { Purse } from "./purse.ts";
import type { NoAnswerWhy, Signatures } from "./told.ts";
import { Unfolding } from "./unfolding.ts";

export type PrivateAsk = { readonly way: Way; readonly purse: Purse; readonly question: PrivateQuestion; readonly approved: readonly Entry[]; readonly signal: AbortSignal };
export type Answered = SignedReceipt & Pick<Asked, "sent"> & { readonly answer: WholeAnswer };
export type LastStep =
  | ({ readonly step: "answered" } & Answered)
  | { readonly step: "not-proven"; readonly why: Exclude<Accepted["verdict"], "good"> }
  | { readonly step: "no-answer"; readonly why: NoAnswerWhy };
export type Step = { readonly step: "waiting"; readonly ahead: number } | { readonly step: "words"; readonly text: string } | { readonly step: "starts-over" } | LastStep;

type OnTheWay = Exclude<FromBox, { tell: "answered" | "no-answer" }>;

const wordsOrNothing = (text: string): Step[] => (text === "" ? [] : [{ step: "words", text }]);

async function follow(unfolding: Unfolding, told: OnTheWay): Promise<Step[]> {
  switch (told.tell) {
    case "waiting":
      return [{ step: "waiting", ahead: told.ahead }];
    case "started":
      return wordsOrNothing(await unfolding.started(told));
    case "piece":
      return wordsOrNothing(await unfolding.piece(told.machine, told.piece));
    case "left":
      return unfolding.left(told.machine) === "starts-over" ? [{ step: "starts-over" }] : [];
    case "checked-again":
    case "asked-again":
      unfolding.startOver();
      return [{ step: "starts-over" }];
  }
}

async function accept(asked: Asked, { answer }: Unfolding, { at, signatures }: Signatures, approved: readonly Entry[]): Promise<LastStep> {
  const whole = answer?.whole ?? null;
  if (answer === null || whole === null) return { step: "not-proven", why: "not-agreed" };
  const delivered = { at, signatures: new Map(signatures.map(({ machine, signature }) => [machine, signature])) };
  const accepted = await acceptAnswer(asked, answer, delivered, approved.map(asRegistryEntry));
  return accepted.verdict === "good" ? { step: "answered", ...accepted.signed, sent: asked.sent, answer: whole } : { step: "not-proven", why: accepted.verdict };
}

export async function* askPrivately({ way, purse, question, approved, signal }: PrivateAsk): AsyncGenerator<Step> {
  const { locked, sent, answerKeys } = await lockQuestion(question, approved.map(asMachine));
  const box = new Box({ way, purse, locked, signal });
  const unfolding = new Unfolding(answerKeys);
  try {
    for await (const told of box.read()) {
      if (told.tell === "no-answer") return yield { step: "no-answer", why: told.why };
      if (told.tell === "answered") return yield await accept({ question, sent }, unfolding, told, approved);
      yield* await follow(unfolding, told);
    }
  } finally {
    await box.forget();
  }
}
