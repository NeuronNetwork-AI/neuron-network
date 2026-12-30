import { askAgain } from "../../composer/actions.ts";
import type { Reply } from "../../conversation/reply.ts";
import type { Turn } from "../../conversation/turn.ts";
import type { Desk } from "../../desk/Desk.ts";
import { Icon } from "../Icon.tsx";
import { ChainButton } from "./ChainButton.tsx";
import { CopyReply } from "./CopyReply.tsx";

type ActionsProps = {
  readonly desk: Desk;
  readonly turn: Turn;
  readonly entryKey: number;
  readonly isPicked: boolean;
};

function cutWords({ ended }: Reply): string | null {
  if (ended === "limit") return "Cut off at the length limit";
  return ended === "full" ? "The conversation is full" : null;
}

export function ReplyActions({ desk, turn, entryKey, isPicked }: ActionsProps) {
  const reply = turn.finished;
  if (!reply) return <div className="m__acts" hidden />;
  const cut = cutWords(reply);
  return (
    <div className="m__acts">
      <CopyReply text={turn.words ?? ""} />
      <button
        className="icon-btn m__act"
        type="button"
        aria-label="Ask again"
        title="Ask again"
        onClick={() => askAgain(desk, turn.text)}
      >
        <Icon name="again" />
      </button>
      <ChainButton desk={desk} reply={reply} entryKey={entryKey} isOpen={isPicked} />
      {cut && <span className="m__cut">{cut}</span>}
    </div>
  );
}
