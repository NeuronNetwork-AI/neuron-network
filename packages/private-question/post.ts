import { rest } from "./rest.ts";

const DEADLINE_MS = 30_000;
const MOST_TRIES = 5;
const FIRST_WAIT_MS = 500;
const TOO_MANY = 429;
const BUSY = 500;

export type Answer = { readonly status: number; readonly text: string };
export type Attempts = { readonly to: string; readonly signal: AbortSignal; readonly send: () => Promise<Answer> };
export type Posting = { readonly url: string; readonly body: object; readonly signal: AbortSignal; readonly tokens?: readonly string[] };

export class Refused extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export class Unreachable extends Error {}

export const isRefusedAs = (error: unknown, code: string): boolean => error instanceof Refused && error.code === code;

export const paidWith = (tokens: readonly string[] = []): string => tokens.map((token) => `PrivateToken token="${token}"`).join(", ");

const untilTooLate = (signal: AbortSignal): AbortSignal => ("any" in AbortSignal ? AbortSignal.any([signal, AbortSignal.timeout(DEADLINE_MS)]) : signal);

export const quietly = (signal: AbortSignal) => ({
  method: "POST",
  credentials: "omit" as const,
  referrerPolicy: "no-referrer" as const,
  signal: untilTooLate(signal),
});

const isGood = ({ status }: Answer): boolean => status >= 200 && status < 300;

function refusalIn({ status, text }: Answer): Refused {
  try {
    const { error, message } = JSON.parse(text);
    return new Refused(String(error), String(message));
  } catch {
    return new Refused("", `The server answered ${status}.`);
  }
}

const canWait = ({ status }: Answer): boolean => status === TOO_MANY || status >= BUSY;

export async function untilAnswered(attempts: Attempts, tries = 1): Promise<unknown> {
  const { to, signal, send } = attempts;
  const answer = await send().catch(() => null);
  signal.throwIfAborted();
  if (answer && isGood(answer)) return JSON.parse(answer.text);
  const isLastTry = tries >= MOST_TRIES;
  if (answer && (isLastTry || !canWait(answer))) throw refusalIn(answer);
  if (isLastTry) throw new Unreachable(`${new URL(to).host} can't be reached.`);
  await rest(FIRST_WAIT_MS * 2 ** tries * (1 + Math.random()), signal);
  signal.throwIfAborted();
  return untilAnswered(attempts, tries + 1);
}

export function post({ url, body, signal, tokens }: Posting): Promise<unknown> {
  const authorization = paidWith(tokens);
  const headers = { "content-type": "application/json", ...(authorization && { authorization }) };
  const send = async (): Promise<Answer> => {
    const answer = await fetch(url, { ...quietly(signal), headers, body: JSON.stringify(body) });
    return { status: answer.status, text: await answer.text() };
  };
  return untilAnswered({ to: url, signal, send });
}
