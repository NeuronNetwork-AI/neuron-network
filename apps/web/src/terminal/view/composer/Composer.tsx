import type { FormEvent } from "react";
import { openSlash, submit } from "../../composer/actions.ts";
import type { Desk } from "../../desk/Desk.ts";
import { focusBox } from "../../desk/speak.ts";
import { listens } from "../listens.ts";
import { PickButton } from "../top/PickButton.tsx";
import { usePart } from "../useDesk.ts";
import { CommandList } from "./CommandList.tsx";
import { HintLine } from "./HintLine.tsx";
import { MessageBox } from "./MessageBox.tsx";
import { SendButton } from "./SendButton.tsx";

const HAS_OWN_PRESS = "textarea, [role='listbox']";

function keepTyping(desk: Desk, press: MouseEvent): void {
  if (!(press.target instanceof Element) || press.target.closest(HAS_OWN_PRESS)) return;
  press.preventDefault();
  if (!press.target.closest("button")) focusBox(desk);
}

function CommandsButton({ desk }: { readonly desk: Desk }) {
  const isOpen = usePart(desk, (state) => state.isOpen);
  const isListing = usePart(desk, (state) => state.isListingCommands);
  return (
    <button
      className="composer__slash"
      type="button"
      aria-haspopup="listbox"
      aria-expanded={isListing}
      aria-controls="cmds"
      disabled={!isOpen}
      onClick={() => openSlash(desk)}
    >
      <kbd aria-hidden="true">/</kbd>
      <span>Commands</span>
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
      <div
        className="composer__box"
        data-box
        ref={listens("mousedown", (press) => keepTyping(desk, press))}
      >
        <label className="sr-only" htmlFor="cli-input">
          Message to the model, or a command
        </label>
        <MessageBox desk={desk} />
        <div className="composer__tools">
          <PickButton desk={desk} place="composer" />
          <CommandsButton desk={desk} />
        </div>
        <SendButton desk={desk} />
        <CommandList desk={desk} />
      </div>
      <HintLine desk={desk} />
      <p className="composer__note">
        {"Public on chain, so don't type anything private. AI can get facts wrong."}
      </p>
    </form>
  );
}
