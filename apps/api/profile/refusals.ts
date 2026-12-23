export const REFUSAL_STATUS = {
  wallet: 400,
  display: 400,
  name: 400,
  taken: 400,
  blocked: 400,
  sheet: 400,
  same: 400,
  message: 400,
  chain: 400,
  stale: 400,
  signature: 400,
  again: 400,
  busy: 429,
  in: 429,
  wait: 429,
  full: 429,
  rate: 429,
  down: 503,
} as const;

export type ProfileErrorCode = keyof typeof REFUSAL_STATUS;

export class ProfileError extends Error {
  readonly code: ProfileErrorCode;
  readonly status: (typeof REFUSAL_STATUS)[ProfileErrorCode];
  readonly retryIn: number | undefined;

  constructor(code: ProfileErrorCode, message: string, retryIn?: number) {
    super(message);
    this.code = code;
    this.status = REFUSAL_STATUS[code];
    this.retryIn = retryIn;
  }
}
