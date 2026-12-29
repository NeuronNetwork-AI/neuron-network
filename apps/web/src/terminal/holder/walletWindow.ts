import type { WalletChoice } from "../../wallet/wallet.ts";
import type { Model } from "../models/model.ts";

export type WalletList =
  | { readonly kind: "empty" | "looking" | "no-wallet" }
  | {
      readonly kind: "choices";
      readonly choices: readonly WalletChoice[];
      readonly isPicked: boolean;
    }
  | { readonly kind: "signing"; readonly name: string; readonly address: string };

export type WalletWindow = {
  readonly isOpen: boolean;
  readonly about: {
    readonly model: Model | null;
    readonly freeName: string | null;
    readonly openedAt: number;
  } | null;
  readonly showsFoot: boolean;
  readonly status: string;
  readonly isStatusError: boolean;
  readonly list: WalletList;
};

export const NEW_WALLET_WINDOW: WalletWindow = {
  isOpen: false,
  about: null,
  showsFoot: false,
  status: "",
  isStatusError: false,
  list: { kind: "empty" },
};
