import type { Reply } from "../../conversation/reply.ts";
import type { Desk } from "../../desk/Desk.ts";
import { toggleReceipt } from "../../desk/receiptActions.ts";
import { plural, seconds } from "../../words.ts";
import { Icon } from "../Icon.tsx";

type ChainButtonProps = {
  readonly desk: Desk;
  readonly reply: Reply;
  readonly entryKey: number;
  readonly isOpen: boolean;
};

export function ChainButton({ desk, reply, entryKey, isOpen }: ChainButtonProps) {
  return (
    <button
      className="m__chain"
      type="button"
      aria-expanded={isOpen}
      aria-controls="receipt"
      ref={(button) => {
        if (button) desk.chainButtons.set(entryKey, button);
      }}
      onClick={() => toggleReceipt(desk, entryKey)}
    >
      <Icon name="check" className="ok" />
      <b>On chain</b>
      <span>{plural(reply.steps, "transaction")}</span>
      <span className="m__chain-time">{`· ${seconds(reply.ms)} s`}</span>
      <Icon name="right" className="go" />
    </button>
  );
}
