import { NEW_CONVERSATION } from "../conversation/conversation.ts";
import type { Conversation } from "../conversation/conversation.ts";
import type { Reply } from "../conversation/reply.ts";
import type { Pass } from "../holder/pass.ts";
import { NEW_WALLET_WINDOW } from "../holder/walletWindow.ts";
import type { WalletWindow } from "../holder/walletWindow.ts";
import type { Recent } from "../memory/recents.ts";
import type { Model } from "../models/model.ts";
import type { HeldTitle } from "./title.ts";
import { NO_NEWS } from "../view/storyNews.ts";
import type { StoryNews } from "../view/storyNews.ts";

export type Hint =
  | { readonly kind: "empty" | "connecting" | "retrying" | "down" | "closed" }
  | {
      readonly kind: "said";
      readonly text: string;
      readonly isError: boolean;
      readonly isKept: boolean;
    };

export type Link = "connecting" | "live" | "down" | "closed";

export type PickButton = "top" | "composer";

export type Receipt = {
  readonly key: number;
  readonly name: string;
  readonly reply: Reply;
  readonly opening: number;
};

export type TerminalState = {
  readonly conversation: Conversation;
  readonly isOpen: boolean;
  readonly link: Link;
  readonly models: readonly Model[];
  readonly picked: string | null;
  readonly textMax: number;
  readonly pass: Pass | null;
  readonly isSigning: boolean;
  readonly walletWindow: WalletWindow;
  readonly draft: string;
  readonly hint: Hint;
  readonly isListingCommands: boolean;
  readonly commandAt: number;
  readonly typed: readonly string[];
  readonly back: number;
  readonly recents: readonly Recent[];
  readonly isRail: boolean;
  readonly isDrawerOpen: boolean;
  readonly menuFrom: PickButton | null;
  readonly menuAt: number;
  readonly receipt: Receipt | null;
  readonly heldTitle: HeldTitle | null;
  readonly story: StoryNews;
  readonly boxFocus: number;
};

export const INITIAL: TerminalState = {
  conversation: NEW_CONVERSATION,
  isOpen: false,
  link: "connecting",
  models: [],
  picked: null,
  textMax: 500,
  pass: null,
  isSigning: false,
  walletWindow: NEW_WALLET_WINDOW,
  draft: "",
  hint: { kind: "connecting" },
  isListingCommands: false,
  commandAt: 0,
  typed: [],
  back: -1,
  recents: [],
  isRail: false,
  isDrawerOpen: false,
  menuFrom: null,
  menuAt: 0,
  receipt: null,
  heldTitle: null,
  story: NO_NEWS,
  boxFocus: 0,
};
