import { useState } from "react";
import type { Character } from "../character/character.ts";
import { useServices } from "../page/services.ts";
import type { ConnectedWallet } from "../wallet/wallet.ts";
import { APPROVE, NAME_HELP, savedAs } from "./nameText.ts";
import type { Profile } from "./profile.ts";
import { NOT_THROUGH, saveName } from "./saveName.ts";
import type { SaveResult } from "./saveName.ts";

export type NameNote = {
  readonly text: string;
  readonly isTold: boolean;
};

export type NameSaving = {
  readonly note: NameNote;
  readonly isSaving: boolean;
  readonly tell: (text: string) => void;
  readonly save: (wallet: ConnectedWallet, character: Character, name: string) => Promise<void>;
  readonly showHelp: () => void;
};

export function useNameSaving(keep: (profile: Profile) => void): NameSaving {
  const { server } = useServices();
  const [note, setNote] = useState<NameNote>({ text: NAME_HELP, isTold: false });
  const [isSaving, setSaving] = useState(false);
  const tell = (text: string) => setNote({ text, isTold: true });
  const finish = (result: SaveResult) => {
    if (result.kind === "not-saved") return tell(result.reason);
    keep(result.profile);
    tell(savedAs(result.profile.name));
  };
  const save = async (wallet: ConnectedWallet, character: Character, name: string) => {
    setSaving(true);
    setNote({ text: "", isTold: false });
    const change = { wallet, character, name };
    await saveName(server, change, () => tell(APPROVE)).then(finish, () => tell(NOT_THROUGH));
    setSaving(false);
  };
  const showHelp = () => {
    if (!isSaving && note.isTold) setNote({ text: NAME_HELP, isTold: false });
  };
  return { note, isSaving, tell, save, showHelp };
}
