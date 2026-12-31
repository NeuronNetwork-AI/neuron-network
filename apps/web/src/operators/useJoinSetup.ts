import { useRef, useState } from "react";
import type { Computer } from "./computers.ts";
import { guessComputer } from "./guessComputer.ts";

export type JoinChoice = {
  readonly write: boolean;
  readonly check: boolean;
  readonly computer: Computer | null;
  readonly background: boolean;
};

const UNOPENED: JoinChoice = { write: true, check: false, computer: null, background: false };

export function useJoinSetup() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState(UNOPENED);
  const open = () => {
    setChoice((chosen) => ({ ...chosen, computer: chosen.computer ?? guessComputer() }));
    dialog.current?.showModal();
  };
  const change = (changes: Partial<JoinChoice>) =>
    setChoice((chosen) => ({ ...chosen, ...changes }));
  return { dialog, choice, open, change };
}

export type JoinSetup = ReturnType<typeof useJoinSetup>;
