import type { FormEvent } from "react";
import { openSlash, submit } from "../../composer/actions.ts";
import type { Desk } from "../../desk/Desk.ts";
import { usePart } from "../useDesk.ts";
import { PickButton } from "../top/PickButton.tsx";
import { CommandList } from "./CommandList.tsx";
import { HintLine } from "./HintLine.tsx";
import { MessageBox } from "./MessageBox.tsx";
import { SendRow } from "./SendRow.tsx";

function SlashButton({ desk }: { readonly desk: Desk }) {
  const isOpen = usePart(desk, (state) => state.isOpen);
  const isListing = usePart(desk, (state) => state.isListingCommands);
  return (
    <button
      className="composer__slash"
      type="button"
      aria-label="Commands"
      aria-haspopup="listbox"
      aria-expanded={isListing}
      aria-controls="cmds"
      disabled={!isOpen}
      onClick={() => openSlash(desk)}
    >
      /
    </button>
  );
}

export function Composer({ desk }: { readonly desk: Desk }) {
  const send = (event: FormEvent) => {
    event.preventDefault();
    submit(desk);
  };
  return (
    <form className="composer" noValidate onSubmit={send}>
      <div className="composer__box" data-box>
        <label className="sr-only" htmlFor="cli-input">
          Message to the model, or a command
        </label>
        <MessageBox desk={desk} />
        <SlashButton desk={desk} />
        <span className="composer__keys">Enter to send</span>
        <SendRow desk={desk}>
          <PickButton desk={desk} place="composer" />
        </SendRow>
        <CommandList desk={desk} />
      </div>
      <HintLine desk={desk} />
      <p className="composer__note">
        {"Public on chain, so don't type anything private. AI can get facts wrong."}
      </p>
    </form>
  );
}
