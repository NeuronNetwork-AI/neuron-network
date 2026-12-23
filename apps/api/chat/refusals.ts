const CROWDED = "Too many people are talking to the model right now. Try again in a minute.";

export const REFUSALS = {
  text: { status: 400, message: "Type a message first." },
  blocked: { status: 400, message: "That can't be written on the chain. Try saying it another way." },
  model: { status: 400, message: "Choose a model first." },
  gone: { status: 404, message: "That conversation has ended." },
  busy: { status: 409, message: "Wait for the answer to your last message." },
  stopped: { status: 409, message: "No model is running on the chain right now. Try again later." },
  rate: { status: 429, message: "That's the most messages one reader can send in an hour. Try again later." },
  many: { status: 429, message: "You have too many conversations open. Wait for an answer to finish." },
  full: { status: 503, message: CROWDED, retryIn: 60 },
} as const satisfies Record<string, { status: number; message: string; retryIn?: number }>;

export type ChatErrorCode = keyof typeof REFUSALS;

export class ChatError extends Error {
  readonly code: ChatErrorCode;
  readonly status: (typeof REFUSALS)[ChatErrorCode]["status"];
  readonly retryIn: number | undefined;

  constructor(code: ChatErrorCode, { message, retryIn }: { message?: string; retryIn?: number } = {}) {
    const refusal: { message: string; retryIn?: number } = REFUSALS[code];
    super(message ?? refusal.message);
    this.code = code;
    this.status = REFUSALS[code].status;
    this.retryIn = retryIn ?? refusal.retryIn;
  }
}

export class TooLongForModel extends Error {
  constructor() {
    super("That message is too long for the model to answer.");
  }
}
