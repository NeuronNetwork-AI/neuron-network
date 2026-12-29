import type { Slip, Step } from "../../../../packages/private-question/ask/index.ts";
import type { Turn } from "../../../../packages/private-question/index.ts";
import type { Trial } from "./trial.ts";

export type Talk = {
  readonly ask: (text: string, signal: AbortSignal) => AsyncIterable<Step>;
  readonly comeBack: (slip: Slip, signal: AbortSignal) => AsyncIterable<Step>;
  readonly forget: (slip: Slip) => Promise<void>;
  readonly end: () => void;
};

export type OpenTalk = (trial: Trial, site: string, said: readonly Turn[]) => Promise<Talk>;

const DAY_SECONDS = 86_400;
const SAMPLING = { temp: 0.7, minP: 0.1, repeat: 1.15, repeatWindow: 64 };
const LONGEST_ANSWER = 400;

const approvedAround = (now: number) => ({
  measurement: "",
  from: now - DAY_SECONDS,
  until: now + DAY_SECONDS,
  provider: 0,
  dataCenter: 0,
  hasEnded: false,
});

export const openTalk: OpenTalk = async ({ model, machines }, site, said) => {
  const [{ forgetQuestion, PrivateConversation, Purse, straightTo }, { fromBase64 }] =
    await Promise.all([
      import("../../../../packages/private-question/ask/index.ts"),
      import("../../../../packages/private-question/bytes.ts"),
    ]);
  const approvedNow = async () =>
    machines.map(({ machine, lockKey }) => ({
      ...approvedAround(Math.floor(Date.now() / 1000)),
      machine,
      key: fromBase64(lockKey),
      models: [model],
    }));
  const way = straightTo(site);
  const conversation = new PrivateConversation({
    wayForOneQuestion: () => way,
    purse: new Purse(way),
    approvedNow,
    model,
    sampling: SAMPLING,
    longestAnswer: LONGEST_ANSWER,
    said,
  });
  return {
    ask: (text, signal) => conversation.ask(text, signal),
    comeBack: (slip, signal) => conversation.comeBack(slip, signal),
    forget: (slip) => forgetQuestion(way, slip),
    end: () => conversation.end(),
  };
};
