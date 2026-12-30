import type { ConnectedWallet } from "../../wallet/wallet.ts";
import type { BarDesk } from "./BarDesk.ts";
import { keepProfile } from "./loadProfile.ts";
import { NO_NOTE, told } from "./note.ts";
import { parseReaderProfile } from "./readerProfile.ts";
import { signedSend } from "./signedSend.ts";
import type { SendResult } from "./signedSend.ts";

const NOT_TAKING = "The story isn't taking characters right now. Try again in a minute.";
const NOT_SIGNED = "Nothing was saved, because the wallet didn't sign it.";
const NOT_THROUGH = "That didn't go through. Check your connection and try again.";
const APPROVE = "Approve the message in your wallet. It's free and moves no funds.";

export type Sheet = {
  readonly name: string;
  readonly trait: string;
  readonly type: string;
  readonly love: string;
};

export type Saving = {
  readonly sheet: Sheet;
  readonly visit: boolean;
  readonly onSaved: () => void;
};

function send(desk: BarDesk, me: ConnectedWallet, { sheet, visit }: Saving) {
  const name = desk.state().profile?.name ?? "";
  const { name: characterName, trait, type, love } = sheet;
  const character = { name: characterName, trait, type, love };
  return signedSend({
    server: desk.server,
    path: "/feed/profile",
    me,
    sheet: { wallet: me.address, name, character, visit },
    unreadable: NOT_TAKING,
    askToApprove: () => desk.change({ savingNote: told(APPROVE) }),
  });
}

function finish(desk: BarDesk, result: SendResult, onSaved: () => void): void {
  if (result.kind === "unsigned") return desk.change({ trouble: NOT_SIGNED });
  if (result.kind === "refused") return desk.change({ trouble: result.reason || NOT_TAKING });
  const profile = parseReaderProfile(result.answer["profile"]);
  if (!profile) return desk.change({ trouble: NOT_THROUGH });
  keepProfile(desk, profile);
  desk.change({ isEditing: false });
  onSaved();
}

export async function saveCharacter(desk: BarDesk, saving: Saving): Promise<void> {
  const { me, guests, isSaving } = desk.state();
  if (!me || !guests || isSaving) return;
  desk.change({ isSaving: true, trouble: "", savingNote: NO_NOTE });
  try {
    finish(desk, await send(desk, me, saving), saving.onSaved);
  } catch {
    desk.change({ trouble: NOT_THROUGH });
  } finally {
    desk.change({ isSaving: false, now: Date.now() });
  }
}
