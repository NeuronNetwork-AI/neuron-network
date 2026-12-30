import { askIdea } from "../../composer/actions.ts";
import type { Desk } from "../../desk/Desk.ts";
import { usePart } from "../useDesk.ts";

const IDEAS = [
  "Write a poem about the ocean",
  "What is a blockchain?",
  "Tell me a bedtime story",
  "What can you do?",
];

export function Ideas({ desk }: { readonly desk: Desk }) {
  const isHeld = usePart(desk, (state) => !state.isOpen || state.conversation.isBusy);
  return (
    <div className="ideas">
      {IDEAS.map((idea) => (
        <button key={idea} type="button" disabled={isHeld} onClick={() => askIdea(desk, idea)}>
          {idea}
        </button>
      ))}
    </div>
  );
}
