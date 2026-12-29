export const REFUSALS = {
  report: { status: 400, message: "That isn't an operator's report." },
  old: { status: 400, message: "Reports no longer carry text from your computer. Update to neuron-node 0.2.0 or later to report a block that differs." },
  chain: { status: 400, message: "That report is for another chain than this one." },
  stale: { status: 400, message: "That report's time is too far from this clock's. Check the operator's clock." },
  signature: { status: 400, message: "The signature isn't the report's key's." },
  again: { status: 400, message: "That report was already sent." },
  ahead: { status: 400, message: "That report's block is past this chain's newest block." },
  hour: { status: 429, message: "This server has taken all the reports it takes in an hour. The next one will do." },
  soon: { status: 429, message: "That key reported a moment ago." },
  full: { status: 429, message: "No new operators can be listed right now." },
  rate: { status: 429, message: "That's a lot of new operators from one place today." },
  log: { status: 503, message: "This server's log of reports is full. Reports aren't taken for now." },
  down: { status: 503, message: "The chain isn't answering right now. The next report will do." },
} as const;

export type OperatorErrorCode = keyof typeof REFUSALS;

export class OperatorError extends Error {
  readonly code: OperatorErrorCode;
  readonly status: (typeof REFUSALS)[OperatorErrorCode]["status"];
  readonly retryIn: number | undefined;

  constructor(code: OperatorErrorCode, { message = REFUSALS[code].message, retryIn }: { message?: string; retryIn?: number } = {}) {
    super(message);
    this.code = code;
    this.status = REFUSALS[code].status;
    this.retryIn = retryIn;
  }
}
