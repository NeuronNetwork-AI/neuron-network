export const REFUSALS = {
  wallet: { status: 400, message: "That isn't a Solana wallet address." },
  day: { status: 429, message: "You've read a lot of lines today." },
  rate: { status: 429, message: "That's a lot of new lines from one place. Try again in a few minutes." },
  full: { status: 429, message: "A lot of people are reading lines right now. Try again in a few minutes." },
  none: { status: 409, message: "There aren't ten new lines for you yet. Try again in a little while." },
  sheet: { status: 409, message: "Those lines have timed out. Start again with ten new ones." },
  picks: { status: 400, message: "That isn't a set of picks this page made. Send it again." },
  empty: { status: 400, message: "Mark at least one line good or not good before you send." },
  message: { status: 400, message: "That isn't a set of picks this page made. Send it again." },
  chain: { status: 400, message: "Those picks were signed for another chain. Start again." },
  stale: { status: 400, message: "That took too long to sign. Send it again." },
  signature: { status: 400, message: "The signature doesn't match the wallet." },
  again: { status: 400, message: "Those picks were already sent." },
  down: { status: 503, message: "Your picks couldn't be saved just now. Send them again in a minute." },
} as const;

export type PickErrorCode = keyof typeof REFUSALS;

export class PickError extends Error {
  readonly code: PickErrorCode;
  readonly status: (typeof REFUSALS)[PickErrorCode]["status"];
  readonly retryIn: number | undefined;

  constructor(code: PickErrorCode, { message = REFUSALS[code].message, retryIn }: { message?: string; retryIn?: number } = {}) {
    super(message);
    this.code = code;
    this.status = REFUSALS[code].status;
    this.retryIn = retryIn;
  }
}
