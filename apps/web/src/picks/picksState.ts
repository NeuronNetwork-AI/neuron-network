import type { ConnectedWallet, WalletChoice } from "../wallet/wallet.ts";
import type { Opening } from "./answers.ts";
import type { Marks } from "./marks.ts";
import type { Sheet } from "./sheet.ts";

export type Panel = "start" | "read" | "review" | "done";

export type StartNote =
  | { readonly kind: "checking" | "unanswered" | "closed" | "free" | "getting" | "no-wallet" }
  | { readonly kind: "choose" }
  | { readonly kind: "picking"; readonly address: string }
  | { readonly kind: "told"; readonly text: string };

export type ReviewNote =
  | { readonly kind: "picking" }
  | { readonly kind: "told"; readonly text: string };

export type DoneNote =
  | { readonly kind: "none" | "getting" }
  | { readonly kind: "told"; readonly text: string };

export type Start = {
  readonly hasWallet: boolean;
  readonly note: StartNote;
  readonly choices: readonly WalletChoice[];
};

export type Dealt = {
  readonly sheet: Sheet;
  readonly marks: Marks;
  readonly at: number;
};

export type PicksState = {
  readonly opening: Opening;
  readonly me: ConnectedWallet | null;
  readonly busy: "dealing" | "sending" | null;
  readonly panel: Panel;
  readonly turn: number;
  readonly start: Start;
  readonly dealt: Dealt | null;
  readonly reviewNote: ReviewNote;
  readonly doneNote: DoneNote;
  readonly signedBy: string | null;
};

export const INITIAL_PICKS: PicksState = {
  opening: { kind: "unknown" },
  me: null,
  busy: null,
  panel: "start",
  turn: 0,
  start: { hasWallet: false, note: { kind: "checking" }, choices: [] },
  dealt: null,
  reviewNote: { kind: "picking" },
  doneNote: { kind: "none" },
  signedBy: null,
};
