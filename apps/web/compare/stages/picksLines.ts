import type { PicksAnswers } from "./picks.ts";

export const OPEN = { size: 10, sheets: 3, picks: 30, wallets: 2 };
export const OPENED = { "/rpc/info": { status: 200, body: { picks: OPEN } } };

const STORY = { who: "ben", name: "Ben", kind: "speech", line: "Did you hear that, over there?" };
const NARRATION = { who: "narrator", name: "Narrator", kind: "narration", line: "Night fell." };

function lineNumber(n: number) {
  const special = n === 2 ? NARRATION : { who: "lily", name: "Lily", kind: "speech" };
  return {
    line: `Line number ${n}: the lantern is still warm, and nobody will say who lit it.`,
    ...special,
    n,
    question: `What does ${n === 2 ? "the narrator tell us" : "Lily say to Ben"}?`,
    exact: n === 1 ? "The lantern is still warm. Who lit it? I did not." : undefined,
    before: n === 2 ? [] : [NARRATION, STORY, { ...STORY, who: "max", name: "Max" }],
  };
}

const TEN = Array.from({ length: 10 }, (_, index) => lineNumber(index + 1));
export const DEALT = { status: 200, body: { sheet: "s1", lines: TEN } };
const TAKEN = { status: 200, body: { ok: true, ...OPEN, sheets: 4, wallets: 3 } };
const TO_SIGN = { status: 200, body: { sign: "my ten picks" } };
export const ANSWERS: PicksAnswers = { deal: [DEALT], prepare: TO_SIGN, submit: TAKEN };
