import type { Desk } from "../desk/Desk.ts";
import { closeCommands, runPicked, submit } from "./actions.ts";
import { commandsFor } from "./commands.ts";
import { recall } from "./history.ts";
import { keyAction, wrapped } from "./keys.ts";
import type { KeyAction, Pressed } from "./keys.ts";

function moveCommand(desk: Desk, by: 1 | -1): void {
  const { commandAt, draft } = desk.state();
  desk.change({ commandAt: wrapped(commandAt, by, commandsFor(draft).length) });
}

function runListed(desk: Desk): void {
  const { commandAt, draft } = desk.state();
  const listed = commandsFor(draft)[commandAt];
  if (listed) runPicked(desk, listed.command);
}

function empty(desk: Desk): void {
  desk.change({ draft: "", back: -1 });
}

function bringBack(desk: Desk, direction: "older" | "newer"): boolean {
  const { typed, back, draft } = desk.state();
  const recalled = recall({ typed, back }, draft, direction);
  if (recalled) desk.change(recalled);
  return recalled !== null;
}

const takes = (run: () => void) => {
  run();
  return true;
};

function act(desk: Desk, action: KeyAction): boolean {
  switch (action.kind) {
    case "move-command":
      return takes(() => moveCommand(desk, action.by));
    case "run-command":
      return takes(() => runListed(desk));
    case "close-commands":
      return takes(() => closeCommands(desk));
    case "send":
      return takes(() => submit(desk));
    case "swallow":
      return true;
    case "empty":
      empty(desk);
      return false;
    case "recall":
      return bringBack(desk, action.direction);
    case "type":
      return false;
  }
}

export function pressKey(desk: Desk, pressed: Omit<Pressed, "isListingCommands">): boolean {
  const isListingCommands = desk.state().isListingCommands;
  return act(desk, keyAction({ ...pressed, isListingCommands }));
}
