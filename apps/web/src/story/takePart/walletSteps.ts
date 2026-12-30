import { stepFor } from "../../wallet/connectNotice.ts";
import { isTouchScreen, PHANTOM_DOWNLOAD, phantomAppLink } from "../../wallet/phantomAppLink.ts";
import type { ConnectedWallet, WalletChoice } from "../../wallet/wallet.ts";
import { restAskNote } from "./askNotes.ts";
import type { BarDesk } from "./BarDesk.ts";
import { loadProfile } from "./loadProfile.ts";
import { linkTo, NO_NOTE, quietly, told } from "./note.ts";
import type { Note } from "./note.ts";

const NONE = "This browser has no Solana wallet. ";
const FRESH = { profile: null, questionId: null, isEditing: false, trouble: "" };

function getWalletNote(): Note {
  if (isTouchScreen()) {
    const open = linkTo("Open this page in Phantom", phantomAppLink());
    return told(NONE, open, ", a free one, to take part.");
  }
  const download = linkTo("Phantom", PHANTOM_DOWNLOAD);
  return told(NONE, download, " is a free one. Install it, then reload this page.");
}

export async function connectHere(desk: BarDesk, choice: WalletChoice): Promise<void> {
  const me = await desk.wallet.connect(choice).catch(() => null);
  if (!me) {
    desk.change({ me: null });
    restAskNote(desk);
    return desk.change({ connectNote: told("The wallet didn't connect. Nothing was shared.") });
  }
  desk.change({ me, connectNote: NO_NOTE, trouble: "", walletList: null });
  restAskNote(desk);
  await loadProfile(desk);
  desk.requestFocus();
}

export function pressConnect(desk: BarDesk): void {
  const step = stepFor(desk.wallet.choices());
  if (step.kind === "connect") return void connectHere(desk, step.choice);
  if (step.kind !== "pick") return desk.change({ connectNote: getWalletNote() });
  const connectNote = quietly("Pick the wallet to use.");
  desk.change({ walletList: step.choices, connectNote });
}

export function adoptWallet(desk: BarDesk, wallet: ConnectedWallet | null): void {
  if (!wallet || desk.state().me?.address === wallet.address) return;
  desk.change({ ...FRESH, me: wallet, connectNote: NO_NOTE, walletList: null });
  restAskNote(desk);
  void loadProfile(desk);
}

export function disconnect(desk: BarDesk): void {
  desk.change({ ...FRESH, me: null });
  desk.wallet.forget();
  restAskNote(desk);
  desk.requestFocus();
}
