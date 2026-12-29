import { lockQuestion } from "../device.ts";
import { PrivateQuestionError } from "../errors.ts";
import type { Accepted } from "../pair/accept.ts";
import { acceptAnswer } from "../pair/accept.ts";
import { isRefusedAs } from "../post.ts";
import type { PrivateQuestion } from "../question.ts";
import { readQuestion } from "../machine.ts";
import type { Asked, SignedReceipt, WholeAnswer } from "../receipt/index.ts";
import { asMachine, asRegistryEntry } from "../registry/index.ts";
import type { Entry } from "../registry/index.ts";
import type { Way } from "../ways/straight.ts";
import { Box, forgetQuestion, newKey } from "./box.ts";
import type { FromBox } from "./box.ts";
import type { Purse } from "./purse.ts";
import type { Slip } from "./slip.ts";
import type { NoAnswerWhy, Signatures } from "./told.ts";
import { Unfolding } from "./unfolding.ts";

const MOST_TRIES = 3;
const GONE = "box";

type Asking = { readonly way: Way; readonly purse: Purse; readonly approved: readonly Entry[]; readonly signal: AbortSignal };
export type PrivateAsk = Asking & { readonly question: PrivateQuestion };
export type PrivateReturn = Asking & { readonly slip: Slip };
export type Answered = SignedReceipt & Pick<Asked, "sent"> & { readonly answer: WholeAnswer };
export type LastStep =
  | ({ readonly step: "answered" } & Answered)
  | { readonly step: "not-proven"; readonly why: Exclude<Accepted["verdict"], "good" | "not-agreed"> }
  | { readonly step: "no-answer"; readonly why: NoAnswerWhy };
export type Step = { readonly step: "left"; readonly slip: Slip } | { readonly step: "waiting"; readonly ahead: number } | { readonly step: "words"; readonly text: string } | { readonly step: "starts-over" } | LastStep;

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

async function accept({ slip: { sent }, approved }: PrivateReturn, { answer }: Unfolding, { at, signatures }: Signatures): Promise<LastStep> {
  const whole = answer?.whole ?? null;
  if (answer === null || whole === null) throw new PrivateQuestionError("damaged");
  const delivered = { at, signatures: new Map(signatures.map(({ machine, signature }) => [machine, signature])) };
  const accepted = await acceptAnswer({ question: readQuestion(sent), sent }, answer, delivered, approved.map(asRegistryEntry));
  if (accepted.verdict === "not-agreed") throw new PrivateQuestionError("damaged");
  return accepted.verdict === "good" ? { step: "answered", ...accepted.signed, sent, answer: whole } : { step: "not-proven", why: accepted.verdict };
}

function canGoBetterNextTime(error: unknown): boolean {
  const wasSpoiledByAMachine = error instanceof PrivateQuestionError && error.refusal === "damaged";
  return isRefusedAs(error, GONE) || wasSpoiledByAMachine;
}

async function* unfold(asking: PrivateReturn, box: Box): AsyncGenerator<Step> {
  const unfolding = new Unfolding(asking.slip.answerKeys);
  for await (const told of box.read()) {
    if (told.tell === "no-answer") return yield { step: "no-answer", why: told.why };
    if (told.tell === "answered") return yield await accept(asking, unfolding, told);
    yield* await follow(unfolding, told);
  }
}

async function* readOnce(asking: PrivateReturn): AsyncGenerator<Step> {
  try {
    yield* unfold(asking, new Box({ ...asking, ...asking.slip }));
  } finally {
    await forgetQuestion(asking.way, asking.slip);
  }
}

async function* askOnce(asking: PrivateReturn): AsyncGenerator<Step> {
  yield { step: "left", slip: asking.slip };
  const box = new Box({ ...asking, ...asking.slip });
  try {
    await box.leave();
    yield* unfold(asking, box);
  } finally {
    await forgetQuestion(asking.way, asking.slip);
  }
}

async function* untilAnswered(asking: PrivateReturn, firstTry: AsyncGenerator<Step>): AsyncGenerator<Step> {
  let trying = firstTry;
  for (let tries = 1; ; tries += 1) {
    try {
      return yield* trying;
    } catch (error) {
      if (tries >= MOST_TRIES || !canGoBetterNextTime(error)) throw error;
    }
    yield { step: "starts-over" };
    trying = askOnce({ ...asking, slip: { ...asking.slip, key: newKey() } });
  }
}

export async function* askPrivately({ question, ...asking }: PrivateAsk): AsyncGenerator<Step> {
  const locked = await lockQuestion(question, asking.approved.map(asMachine));
  const first = { ...asking, slip: { key: newKey(), ...locked } };
  yield* untilAnswered(first, askOnce(first));
}

export async function* comeBackTo(asking: PrivateReturn): AsyncGenerator<Step> {
  yield* untilAnswered(asking, readOnce(asking));
}
