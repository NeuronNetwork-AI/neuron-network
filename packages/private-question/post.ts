import { rest } from "./rest.ts";

const DEADLINE_MS = 30_000;
const MOST_TRIES = 5;
const FIRST_WAIT_MS = 500;
const BUSY = 500;

export type Posting = { readonly url: string; readonly body: object; readonly signal: AbortSignal; readonly token?: string };

export class Refused extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

type Answer = { readonly status: number; readonly text: string };

const isGood = ({ status }: Answer): boolean => status >= 200 && status < 300;

function refusalIn({ status, text }: Answer): Refused {
  try {
    const { error, message } = JSON.parse(text);
    return new Refused(String(error), String(message));
  } catch {
    return new Refused("", `The server answered ${status}.`);
  }
}

async function send({ url, body, signal, token }: Posting): Promise<Answer> {
  const answer = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token && { authorization: `PrivateToken token="${token}"` }) },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(DEADLINE_MS)]),
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  return { status: answer.status, text: await answer.text() };
}

export async function post(posting: Posting, tries = 1): Promise<unknown> {
  const { url, signal } = posting;
  const answer = await send(posting).catch(() => null);
  signal.throwIfAborted();
  if (answer && isGood(answer)) return JSON.parse(answer.text);
  const isLastTry = tries >= MOST_TRIES;
  if (answer && (isLastTry || answer.status < BUSY)) throw refusalIn(answer);
  if (isLastTry) throw new Error(`${new URL(url).host} can't be reached.`);
  await rest(FIRST_WAIT_MS * 2 ** tries * (1 + Math.random()), signal);
  signal.throwIfAborted();
  return post(posting, tries + 1);
}
