import { fromBase64 } from "../../../packages/private-question/relay/index.ts";
import type { LockedQuestion } from "../../../packages/private-question/relay/index.ts";
import { MOST_TOKENS, priceOf } from "../../../packages/private-question/tokens/index.ts";
import type { Till } from "../../../packages/private-question/tokens/index.ts";
import { PrivateRefusal } from "./refusals.ts";

const PRIVATE_TOKEN = /^PrivateToken token="([A-Za-z0-9_-]{216})"$/;

export type Token = ReturnType<typeof fromBase64>;
export type Payment = { readonly till: Till; readonly tokens: readonly Token[] };

function readToken(credential: string): Token {
  const [, written] = PRIVATE_TOKEN.exec(credential) ?? [];
  if (written === undefined) throw new PrivateRefusal("token");
  return fromBase64(written.replaceAll("-", "+").replaceAll("_", "/"));
}

export function tokensIn(authorization = ""): Token[] {
  const credentials = authorization.split(", ");
  const hasOneTwice = new Set(credentials).size < credentials.length;
  if (hasOneTwice || credentials.length > MOST_TOKENS) throw new PrivateRefusal("token");
  return credentials.map(readToken);
}

export function payFor(locked: LockedQuestion, { till, tokens }: Payment, ask: () => void): void {
  if (tokens.length !== priceOf(locked)) throw new PrivateRefusal("price");
  if (tokens.some((token) => till.isSpent(token))) throw new PrivateRefusal("token");
  ask();
  for (const token of tokens) till.spend(token);
}
