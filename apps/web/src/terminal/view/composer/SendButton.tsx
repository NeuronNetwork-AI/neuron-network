import type { Desk } from "../../desk/Desk.ts";
import type { TerminalState } from "../../desk/state.ts";
import { Icon } from "../Icon.tsx";
import { usePart } from "../useDesk.ts";

const WARN_WITHIN = 100;

function cannotSend({ isOpen, conversation, isSigning, draft, textMax }: TerminalState): boolean {
  const isHeld = !isOpen || conversation.isBusy || isSigning;
  return isHeld || !draft.trim() || draft.length > textMax;
}

function Count({ desk }: { readonly desk: Desk }) {
  const length = usePart(desk, (state) => state.draft.length);
  const textMax = usePart(desk, (state) => state.textMax);
  return (
    <span
      className={length > textMax ? "composer__count is-over" : "composer__count"}
      aria-hidden="true"
    >
      {length > textMax - WARN_WITHIN ? `${length}/${textMax}` : ""}
    </span>
  );
}

export function SendButton({ desk }: { readonly desk: Desk }) {
  const isDisabled = usePart(desk, cannotSend);
  const isAnswering = usePart(desk, (state) => state.conversation.isBusy);
  return (
    <>
      <Count desk={desk} />
      <button
        className={isAnswering ? "composer__send is-answering" : "composer__send"}
        type="submit"
        disabled={isDisabled}
        aria-label="Send"
      >
        <Icon name="send" />
        <Icon name="answering" />
      </button>
    </>
  );
}
