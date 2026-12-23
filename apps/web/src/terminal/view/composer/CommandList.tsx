import { runPicked } from "../../composer/actions.ts";
import { commandsFor } from "../../composer/commands.ts";
import type { CommandLine } from "../../composer/commands.ts";
import type { Desk } from "../../desk/Desk.ts";
import { listens } from "../listens.ts";
import { usePart } from "../useDesk.ts";
import { commandId } from "./commandId.ts";

type OptionProps = CommandLine & {
  readonly desk: Desk;
  readonly isSelected: boolean;
};

function Option({ desk, command, what, isSelected }: OptionProps) {
  return (
    <div
      className="menu__cmd"
      id={commandId(command)}
      role="option"
      aria-selected={isSelected}
      ref={(option) => {
        const keeps = listens("mousedown", (event) => event.preventDefault())(option);
        const picks = listens("click", () => runPicked(desk, command))(option);
        return () => {
          keeps();
          picks();
        };
      }}
    >
      <b>{command}</b>
      <span>{what}</span>
    </div>
  );
}

export function CommandList({ desk }: { readonly desk: Desk }) {
  const isListing = usePart(desk, (state) => state.isListingCommands);
  const draft = usePart(desk, (state) => state.draft);
  const at = usePart(desk, (state) => state.commandAt);
  return (
    <div
      className="menu menu--cmds"
      id="cmds"
      role="listbox"
      aria-label="Commands"
      hidden={!isListing}
    >
      {isListing && (
        <>
          <p className="menu__label">Commands</p>
          {commandsFor(draft).map((line, index) => (
            <Option key={line.command} desk={desk} isSelected={index === at} {...line} />
          ))}
          <p className="menu__keys">↑ ↓ to move · Enter to pick · Esc to close</p>
        </>
      )}
    </div>
  );
}
