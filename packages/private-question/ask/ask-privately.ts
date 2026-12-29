import type { AnswerKeys } from "../device.ts";
import { lockQuestion } from "../device.ts";
import { PrivateQuestionError } from "../errors.ts";
import type { Accepted } from "../pair/accept.ts";
import { acceptAnswer } from "../pair/accept.ts";
import { Refused } from "../post.ts";
import type { PrivateQuestion } from "../question.ts";
import type { Asked, SignedReceipt, WholeAnswer } from "../receipt/index.ts";
import { asMachine, asRegistryEntry } from "../registry/index.ts";
import type { Entry } from "../registry/index.ts";
import { Box } from "./box.ts";
import type { FromBox, Left } from "./box.ts";
import type { Purse } from "./purse.ts";
import type { NoAnswerWhy, Signatures } from "./told.ts";
import { Unfolding } from "./unfolding.ts";

const MOST_TIMES_ASKED = 3;
const GONE = "box";

export type PrivateAsk = { readonly site: string; readonly purse: Purse; readonly question: PrivateQuestion; readonly approved: readonly Entry[]; readonly signal: AbortSignal };
export type Answered = SignedReceipt & Pick<Asked, "sent"> & { readonly answer: WholeAnswer };
export type LastStep =
  | ({ readonly step: "answered" } & Answered)
  | { readonly step: "not-proven"; readonly why: Exclude<Accepted["verdict"], "good" | "not-agreed"> }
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
      unfolding.startOver();
      return [{ step: "starts-over" }];
  }
}

type Asking = { readonly left: Left; readonly asked: Asked; readonly answerKeys: AnswerKeys; readonly approved: readonly Entry[] };

async function accept({ asked, approved }: Asking, { answer }: Unfolding, { at, signatures }: Signatures): Promise<LastStep> {
  const whole = answer?.whole ?? null;
  if (answer === null || whole === null) throw new PrivateQuestionError("damaged");
  const delivered = { at, signatures: new Map(signatures.map(({ machine, signature }) => [machine, signature])) };
  const accepted = await acceptAnswer(asked, answer, delivered, approved.map(asRegistryEntry));
  if (accepted.verdict === "not-agreed") throw new PrivateQuestionError("damaged");
  return accepted.verdict === "good" ? { step: "answered", ...accepted.signed, sent: asked.sent, answer: whole } : { step: "not-proven", why: accepted.verdict };
}

function canGoBetterNextTime(error: unknown): boolean {
  const wasForgotten = error instanceof Refused && error.code === GONE;
  const wasSpoiledByAMachine = error instanceof PrivateQuestionError && error.refusal === "damaged";
  return wasForgotten || wasSpoiledByAMachine;
}

async function* askOnce(asking: Asking): AsyncGenerator<Step> {
  const unfolding = new Unfolding(asking.answerKeys);
  const box = new Box(asking.left);
  try {
    for await (const told of box.read()) {
      if (told.tell === "no-answer") return yield { step: "no-answer", why: told.why };
      if (told.tell === "answered") return yield await accept(asking, unfolding, told);
      yield* await follow(unfolding, told);
    }
  } finally {
    await box.forget();
  }
}

export async function* askPrivately({ site, purse, question, approved, signal }: PrivateAsk): AsyncGenerator<Step> {
  const { locked, sent, answerKeys } = await lockQuestion(question, approved.map(asMachine));
  const asking = { left: { site, purse, locked, signal }, asked: { question, sent }, answerKeys, approved };
  for (let asked = 1; ; asked += 1) {
    try {
      return yield* askOnce(asking);
    } catch (error) {
      if (asked >= MOST_TIMES_ASKED || !canGoBetterNextTime(error)) throw error;
    }
    yield { step: "starts-over" };
  }
}
