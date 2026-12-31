export type LaneErrorCode = "no-such-model" | "not-enough-funds" | "question-too-long" | "level-not-yet" | "answer-timeout" | "no-answer" | "chain-unreachable" | "refused" | "no-machines" | "list-unsure" | "site-unreachable" | "not-proven" | "page-not-approved";

export class LaneError extends Error {
  readonly code: LaneErrorCode;

  constructor(code: LaneErrorCode, message: string, cause?: unknown) {
    super(message, cause ? { cause } : undefined);
    this.name = "LaneError";
    this.code = code;
  }
}

const NO_FUNDS = /insufficient (funds|lamports)|debit an account but found no record of a prior credit|InsufficientFunds/i;
const NO_CHAIN = /fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR|no WebSocket|socket hang up|network|aborted/i;

type Thrown = { message?: unknown; cause?: { message?: unknown } | null } | null | undefined;

export function explain(thrown: unknown, { rpc, wallet }: { rpc: string; wallet: string }): LaneError {
  if (thrown instanceof LaneError) return thrown;
  const e = thrown as Thrown;
  const text = `${e && e.message ? e.message : e}${e && e.cause && e.cause.message ? ` ${e.cause.message}` : ""}`;
  if (NO_FUNDS.test(text)) return new LaneError("not-enough-funds", `The wallet ${wallet} has not enough SOL to pay for this. Add test funds to it and ask again.`, e);
  if (/conversation is full/.test(text)) return new LaneError("question-too-long", `The question is too long for the conversation: ${text.replace(/^lane: /, "")}.`, e);
  if (/doesn't take a level/.test(text)) return new LaneError("level-not-yet", `This chain does not take a level yet: it starts at a set slot, and until then a conversation can only be opened without one. Leave level out of NeuronLane for now, or try again after that slot.`, e);
  if (/answer timed out/.test(text)) return new LaneError("answer-timeout", `The chain at ${rpc} took the question but its answer did not arrive in time. Ask again, or look at the conversation in the explorer.`, e);
  if (/request ended without an answer/.test(text)) return new LaneError("no-answer", "The question ended without an answer: it expired, or it was cancelled. You were not charged for it.", e);
  if (NO_CHAIN.test(text)) return new LaneError("chain-unreachable", `The chain at ${rpc} did not answer. Check the address and that the node is running.`, e);
  return new LaneError("refused", `The chain refused this: ${text.replace(/^lane: /, "")}`, e);
}
