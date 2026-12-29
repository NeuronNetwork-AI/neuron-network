import type { FormEvent } from "react";
import type { Character } from "../character/character.ts";
import type { ConnectedWallet } from "../wallet/wallet.ts";
import { alreadyNamed } from "./nameText.ts";
import type { Profile } from "./profile.ts";
import { useNameBox } from "./useNameBox.ts";
import type { NameBox } from "./useNameBox.ts";
import { useNameSaving } from "./useNameSaving.ts";
import type { NameSaving } from "./useNameSaving.ts";

export type Renaming = {
  readonly wallet: ConnectedWallet;
  readonly profile: Profile;
  readonly character: Character;
};

export type NameForm = Pick<NameSaving, "note" | "isSaving" | "showHelp"> & {
  readonly box: NameBox["ref"];
  readonly canRename: boolean;
  readonly submit: (event: FormEvent) => void;
};

export function useNameForm(renaming: Renaming | null, keep: (profile: Profile) => void): NameForm {
  const { ref, tidy } = useNameBox(renaming && (renaming.profile.name ?? ""));
  const { note, isSaving, tell, save, showHelp } = useNameSaving(keep);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isSaving || !renaming) return;
    const name = tidy();
    if (name === null) return;
    if (name === (renaming.profile.name ?? "")) return tell(alreadyNamed(name));
    void save(renaming.wallet, renaming.character, name);
  };
  return { box: ref, note, isSaving, showHelp, canRename: renaming !== null, submit };
}
