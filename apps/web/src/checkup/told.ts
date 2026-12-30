import type { WalletChoice } from "../wallet/wallet.ts";

export type Told =
  | { readonly kind: "nothing" }
  | { readonly kind: "said"; readonly text: string }
  | { readonly kind: "no-wallet"; readonly isTouch: boolean }
  | {
      readonly kind: "choose";
      readonly choices: readonly WalletChoice[];
      readonly onPick: (choice: WalletChoice) => void;
    }
  | { readonly kind: "sent"; readonly text: string; readonly signatures: readonly string[] };

export type Tell = (told: Told) => void;

export const NOTHING_TOLD: Told = { kind: "nothing" };

export const said = (text: string): Told => ({ kind: "said", text });
