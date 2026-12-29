import type { ConnectedWallet, WalletChoice } from "../../wallet/wallet.ts";
import type { AskRules, GuestRules } from "../feed/events.ts";
import { NO_NOTE } from "./note.ts";
import type { Note } from "./note.ts";
import type { ReaderProfile } from "./readerProfile.ts";

export type Mode = "character" | "ask";

export type Picks = {
  readonly trait: string;
  readonly type: string;
  readonly love: string;
};

export type CharacterChoices = Picks & {
  readonly rules: GuestRules;
};

export type BarState = {
  readonly asks: AskRules | null;
  readonly guests: GuestRules | null;
  readonly isJoinClosed: boolean;
  readonly me: ConnectedWallet | null;
  readonly chosen: Mode;
  readonly isEditing: boolean;
  readonly isSaving: boolean;
  readonly isSending: boolean;
  readonly isLoading: boolean;
  readonly questionId: string | null;
  readonly profile: ReaderProfile | null;
  readonly againAt: number;
  readonly now: number;
  readonly trouble: string;
  readonly savingNote: Note;
  readonly askNote: Note;
  readonly connectNote: Note;
  readonly walletList: readonly WalletChoice[] | null;
  readonly askTo: string;
  readonly choices: CharacterChoices | null;
  readonly focusTurn: number;
};

export const INITIAL_BAR: BarState = {
  asks: null,
  guests: null,
  isJoinClosed: false,
  me: null,
  chosen: "character",
  isEditing: false,
  isSaving: false,
  isSending: false,
  isLoading: false,
  questionId: null,
  profile: null,
  againAt: 0,
  now: 0,
  trouble: "",
  savingNote: NO_NOTE,
  askNote: NO_NOTE,
  connectNote: NO_NOTE,
  walletList: null,
  askTo: "",
  choices: null,
  focusTurn: 0,
};
