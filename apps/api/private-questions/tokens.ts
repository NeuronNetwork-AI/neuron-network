import { fromBase64 } from "../../../packages/private-question/relay/index.ts";
import type { Till } from "../../../packages/private-question/tokens/index.ts";
import { PrivateRefusal } from "./refusals.ts";

const PRIVATE_TOKEN = /^PrivateToken token="([A-Za-z0-9_-]{216})"$/;

export type Token = ReturnType<typeof fromBase64>;

export function tokenIn(authorization: string | undefined): Token {
  const [, written] = PRIVATE_TOKEN.exec(authorization ?? "") ?? [];
  if (written === undefined) throw new PrivateRefusal("token");
  return fromBase64(written.replaceAll("-", "+").replaceAll("_", "/"));
}

export function spendOn(till: Till, token: Token, ask: () => void): void {
  if (till.isSpent(token)) throw new PrivateRefusal("token");
  ask();
  till.spend(token);
}
