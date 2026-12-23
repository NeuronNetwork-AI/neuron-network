import type { ReactNode } from "react";
import type { Desk } from "../../desk/Desk.ts";
import type { TerminalState } from "../../desk/state.ts";
import { Icon } from "../Icon.tsx";
import { usePart } from "../useDesk.ts";

const WARN_WITHIN = 100;

function cannotSend({ isOpen, conversation, isSigning, draft, textMax }: TerminalState): boolean {
  const isHeld = !isOpen || conversation.isBusy || isSigning;
  return isHeld || !draft.trim() || draft.length > textMax;
}

type SendRowProps = {
  readonly desk: Desk;
  readonly children: ReactNode;
};

export function SendRow({ desk, children }: SendRowProps) {
  const length = usePart(desk, (state) => state.draft.length);
  const textMax = usePart(desk, (state) => state.textMax);
  const isDisabled = usePart(desk, cannotSend);
  return (
    <>
      <span
        className={length > textMax ? "composer__count is-over" : "composer__count"}
        aria-hidden="true"
      >
        {length > textMax - WARN_WITHIN ? `${length}/${textMax}` : ""}
      </span>
      {children}
      <button className="composer__send" type="submit" disabled={isDisabled} aria-label="Send">
        <Icon name="send" />
      </button>
    </>
  );
}
