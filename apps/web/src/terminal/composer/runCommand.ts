import { hasLines } from "../conversation/conversation.ts";
import { lastSession } from "../conversation/numbering.ts";
import type { Desk } from "../desk/Desk.ts";
import { clearScreen, newConversation } from "../desk/leave.ts";
import { complain, note, noteText, remark } from "../desk/speak.ts";
import { disconnect } from "../holder/holderPass.ts";
import { openWallet } from "../holder/openWallet.ts";
import { readPass } from "../holder/passes.ts";
import { heldModel } from "../models/choice.ts";
import { commandNamed } from "./commands.ts";

function startNew(desk: Desk): void {
  const { conversation } = desk.state();
  if (conversation.chat || hasLines(conversation)) return newConversation(desk);
  remark(desk, "This is already a new conversation.");
}

function showSession(desk: Desk): void {
  const session = lastSession(desk.state().conversation);
  if (!session) return noteText(desk, "There's no session yet. Send a message first.");
  note(desk, { kind: "session", session });
}

function clear(desk: Desk): void {
  if (desk.state().conversation.isBusy) {
    return complain(desk, "Wait for the answer to finish first.");
  }
  clearScreen(desk);
}

function wallet(desk: Desk): void {
  if (desk.wallet.current() || readPass(desk)) return disconnect(desk);
  const model = heldModel(desk.state().models);
  if (!model) return noteText(desk, "No model here needs a wallet right now.");
  openWallet(desk, model);
}

const RUNS: ReadonlyMap<string, (desk: Desk) => void> = new Map([
  ["/help", (desk: Desk) => note(desk, { kind: "help" })],
  ["/?", (desk: Desk) => note(desk, { kind: "help" })],
  ["/new", startNew],
  ["/session", showSession],
  ["/clear", clear],
  ["/wallet", wallet],
]);

export function runCommand(desk: Desk, line: string): void {
  const command = commandNamed(line);
  const run = RUNS.get(command);
  if (run) return run(desk);
  note(desk, { kind: "unknown-command", command });
}
