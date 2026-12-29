import type { Answered, Step } from "../../../../packages/private-question/ask/index.ts";

export type KeptAnswer = {
  readonly question: string;
  readonly answer: string;
  readonly answered: Answered;
};
type NoAnswerWhy = Extract<Step, { step: "no-answer" }>["why"];

export type Progress =
  | { readonly kind: "locking" | "asking-again" | "writing" | "stopped" }
  | { readonly kind: "checked" | "kept"; readonly answered: Answered }
  | { readonly kind: "waiting"; readonly ahead: number }
  | { readonly kind: "failed"; readonly why: string };

export type Exchange = {
  readonly id: number;
  readonly question: string;
  readonly answer: string;
  readonly progress: Progress;
};

const NOT_CHECKED =
  "The answer came without proof that two approved machines gave it, so it isn't shown. Ask again.";
const NO_ANSWER: Readonly<Record<NoAnswerWhy, string>> = {
  "bad-group": "The machines this was locked for changed. Ask again.",
  "line-full": "Too many questions are waiting. Try again in a few minutes.",
  "no-machines-left": "No two machines are free to answer. Try again in a few minutes.",
  "machines-disagree": "The machines didn't agree on an answer, so none is shown. Ask again.",
  unreadable: "The machines couldn't open this question. Ask again.",
};

const failed = (exchange: Exchange, why: string): Exchange => ({
  ...exchange,
  answer: "",
  progress: { kind: "failed", why },
});

const isAnswered = (kind: Progress["kind"]): boolean => kind === "checked" || kind === "kept";

export function isOver({ progress: { kind } }: Exchange): boolean {
  return isAnswered(kind) || kind === "stopped" || kind === "failed";
}

export function newExchange(id: number, question: string): Exchange {
  return { id, question, answer: "", progress: { kind: "locking" } };
}

export function keptExchange(id: number, { question, answer, answered }: KeptAnswer): Exchange {
  return { id, question, answer, progress: { kind: "kept", answered } };
}

export function answeredIn(exchanges: readonly Exchange[]): Answered[] {
  return exchanges.flatMap(({ progress }) =>
    progress.kind === "checked" || progress.kind === "kept" ? [progress.answered] : [],
  );
}

export function afterStep(exchange: Exchange, step: Step): Exchange {
  switch (step.step) {
    case "left":
      return exchange;
    case "waiting":
      return { ...exchange, progress: { kind: "waiting", ahead: step.ahead } };
    case "words":
      return { ...exchange, answer: exchange.answer + step.text, progress: { kind: "writing" } };
    case "starts-over":
      return { ...exchange, answer: "", progress: { kind: "asking-again" } };
    case "answered":
      return {
        ...exchange,
        answer: new TextDecoder().decode(step.answer.words),
        progress: { kind: "checked", answered: step },
      };
    case "not-proven":
      return failed(exchange, NOT_CHECKED);
    case "no-answer":
      return failed(exchange, NO_ANSWER[step.why]);
  }
}

export function afterStopping(exchange: Exchange): Exchange {
  return isOver(exchange) ? exchange : { ...exchange, answer: "", progress: { kind: "stopped" } };
}

export function afterError(exchange: Exchange, error: unknown): Exchange {
  return failed(exchange, error instanceof Error ? error.message : "Something went wrong here.");
}

export function progressText({ progress }: Exchange): string {
  switch (progress.kind) {
    case "locking":
      return "Locking your question on this device…";
    case "waiting":
      return waitingText(progress.ahead);
    case "asking-again":
      return "Asking other machines…";
    case "writing":
      return "Being written, not checked yet";
    case "checked":
      return "Checked: two machines on the list signed this same answer";
    case "kept":
      return "From your file: two machines signed this same answer";
    case "stopped":
      return "Stopped. This question isn't part of the conversation.";
    case "failed":
      return progress.why;
  }
}

function waitingText(ahead: number): string {
  if (ahead === 0) return "Sent locked. Two machines are about to answer…";
  return ahead === 1 ? "1 question is before yours…" : `${ahead} questions are before yours…`;
}
