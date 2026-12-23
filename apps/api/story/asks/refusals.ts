export const STATUS_OF = {
  wallet: 400,
  to: 400,
  text: 400,
  blocked: 400,
  message: 400,
  chain: 400,
  stale: 400,
  signature: 400,
  again: 400,
  busy: 429,
  wait: 429,
  rate: 429,
  full: 429,
} as const;

export type AskErrorCode = keyof typeof STATUS_OF;

export class AskError extends Error {
  readonly code: AskErrorCode;
  readonly status: (typeof STATUS_OF)[AskErrorCode];
  readonly retryIn: number | undefined;

  constructor(code: AskErrorCode, message: string, retryIn?: number) {
    super(message);
    this.code = code;
    this.status = STATUS_OF[code];
    this.retryIn = retryIn;
  }
}
