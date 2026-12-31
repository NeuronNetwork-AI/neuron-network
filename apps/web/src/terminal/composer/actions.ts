import type { Desk } from "../desk/Desk.ts";
import { complain, focusBox, hush } from "../desk/speak.ts";
import { TYPED_KEY } from "../memory/keys.ts";
import { remembered } from "../memory/typed.ts";
import { sendMessage } from "../send/sendMessage.ts";
import { commandsFor, messageFrom } from "./commands.ts";
import { runCommand } from "./runCommand.ts";

export function remember(desk: Desk, text: string): void {
  const typed = remembered(desk.state().typed, text);
  desk.change({ typed, back: -1 });
  desk.tab.write(TYPED_KEY, JSON.stringify(typed));
}

export function closeCommands(desk: Desk): void {
  if (desk.state().isListingCommands) desk.change({ isListingCommands: false, commandAt: 0 });
}

function listFor(desk: Desk, draft: string): void {
  const count = commandsFor(draft).length;
  if (count === 0) return closeCommands(desk);
  const commandAt = Math.min(desk.state().commandAt, count - 1);
  desk.change({ isListingCommands: true, commandAt });
}

export function typeDraft(desk: Desk, draft: string): void {
  const { hint } = desk.state();
  if (hint.kind === "said" && hint.isKept) hush(desk);
  desk.change({ draft });
  listFor(desk, draft);
}

export function openSlash(desk: Desk): void {
  if (!desk.state().isOpen) return;
  if (desk.state().isListingCommands) {
    closeCommands(desk);
    return focusBox(desk);
  }
  desk.change({ draft: "/", commandAt: 0 });
  focusBox(desk);
  listFor(desk, "/");
}

export function runPicked(desk: Desk, command: string): void {
  desk.change({ draft: "" });
  closeCommands(desk);
  remember(desk, command);
  hush(desk);
  runCommand(desk, command);
  if (!desk.state().walletWindow.isOpen) focusBox(desk);
}

export function submit(desk: Desk, draft = desk.state().draft): void {
  const text = messageFrom(draft);
  if (!desk.state().isOpen || !text) return;
  closeCommands(desk);
  hush(desk);
  remember(desk, text);
  if (text.startsWith("/")) {
    desk.change({ draft: "" });
    return runCommand(desk, text);
  }
  const { conversation, textMax } = desk.state();
  if (conversation.isBusy) return complain(desk, "Wait for the answer to your last message.");
  if (text.length > textMax) return complain(desk, `A message can be up to ${textMax} characters.`);
  desk.change({ draft: "" });
  void sendMessage(desk, text);
}

export function askIdea(desk: Desk, idea: string): void {
  const { isOpen, conversation } = desk.state();
  if (!isOpen || conversation.isBusy) return;
  desk.change({ draft: idea });
  submit(desk, idea);
}

export function askAgain(desk: Desk, text: string): void {
  if (!desk.state().isOpen) return;
  if (desk.state().conversation.isBusy) {
    return complain(desk, "Wait for the answer to finish first.");
  }
  void sendMessage(desk, text);
}
