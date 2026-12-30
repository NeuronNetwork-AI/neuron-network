import type { WalletChoice } from "./wallet.ts";

export type ConnectNotice =
  | { readonly kind: "closed" }
  | { readonly kind: "no-wallet" }
  | { readonly kind: "refused" }
  | { readonly kind: "pick"; readonly choices: readonly WalletChoice[] };

export type ConnectStep =
  | ConnectNotice
  | { readonly kind: "connect"; readonly choice: WalletChoice };

export const CLOSED: ConnectNotice = { kind: "closed" };

export function stepFor(choices: readonly WalletChoice[]): ConnectStep {
  const [only, another] = choices;
  if (!only) return { kind: "no-wallet" };
  return another ? { kind: "pick", choices } : { kind: "connect", choice: only };
}
