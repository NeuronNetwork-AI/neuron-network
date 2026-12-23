import {
  added,
  changeTurn,
  currentPane,
  removed,
  turnOf,
  withNewPane,
} from "../conversation/conversation.ts";
import { endedWith } from "../conversation/endings.ts";
import { numbered } from "../conversation/numbering.ts";
import { failed, newTurn, working } from "../conversation/turn.ts";
import type { Desk } from "../desk/Desk.ts";
import { modelName } from "../desk/hear.ts";
import { endChat } from "../desk/leave.ts";
import { startRecent } from "../desk/shelf.ts";
import { converse, noteText } from "../desk/speak.ts";
import { follow } from "../desk/stream.ts";
import { holderPass } from "../holder/holderPass.ts";
import { PASS_KEY } from "../memory/keys.ts";
import { chosenModel } from "../models/choice.ts";
import type { Model } from "../models/model.ts";
import { postMessage } from "./chatServer.ts";
import type { Message, Posted } from "./chatServer.ts";
import type { Attempt } from "./attempt.ts";
import { refused } from "./refused.ts";

function target(desk: Desk): Model | null {
  const { models, picked, conversation } = desk.state();
  const chosen = chosenModel(models, picked);
  if (!conversation.chat) return chosen;
  return models.find((model) => model.id === conversation.chatModel) ?? chosen;
}

export function putBack(desk: Desk, text: string): void {
  if (!desk.state().draft) desk.change({ draft: text });
}

function addLine(desk: Desk, text: string, to: Model | null): number {
  const { conversation } = desk.state();
  if (!conversation.chat && currentPane(conversation).length > 0) converse(desk, withNewPane);
  const { chat, chatModel, nextKey } = desk.state().conversation;
  const id = chat ? chatModel : (to?.id ?? null);
  const name = modelName(desk, id ?? chatModel ?? desk.state().picked);
  const turn = working(newTurn(text, name), "Sending");
  converse(desk, (current) => ({ ...added(current, { kind: "turn", turn }), sending: nextKey }));
  return nextKey;
}

function messageFor(desk: Desk, { text, to, pass }: Attempt): Message {
  const { chat } = desk.state().conversation;
  const withPass = pass === null ? {} : { pass };
  if (chat) return { chat, text, ...withPass };
  return { text, ...(to && { model: to.id }), ...withPass };
}

function sent(desk: Desk, { text, to, key }: Attempt, chat: string, turn: number): void {
  const { conversation } = desk.state();
  if (chat !== conversation.chat) {
    const chatModel = to?.id ?? null;
    converse(desk, (current) => ({ ...current, chat, chatModel }));
    startRecent(desk, chat, text, chatModel);
    follow(desk);
    return;
  }
  const line = turnOf(conversation, key);
  if (line && line.number === null && !conversation.numbered.has(turn)) {
    converse(desk, (current) => numbered(current, turn, key));
  }
}

function answered(desk: Desk, attempt: Attempt, posted: Posted): void {
  const { key } = attempt;
  converse(desk, (current) => ({
    ...current,
    sending: current.sending === key ? null : current.sending,
  }));
  if (posted.kind === "sent") return sent(desk, attempt, posted.chat, posted.turn);
  converse(desk, (current) => ({ ...changeTurn(current, key, failed), isBusy: false }));
  const refusal = refused(desk, attempt, posted);
  if (refusal === "start-again") {
    endChat(desk);
    converse(desk, (current) => {
      const without = removed(current, key);
      return endedWith(without, "That conversation had ended, so this message starts a new one.");
    });
    void sendMessage(desk, attempt.text, true);
  }
  if (refusal === "sign-in-again") void signInAgain(desk, attempt);
}

async function signInAgain(desk: Desk, { key, to, text }: Attempt): Promise<void> {
  desk.tab.remove(PASS_KEY);
  converse(desk, (current) => removed(current, key));
  noteText(desk, "Your sign-in has run out, so your wallet is asked again.");
  if (to && (await holderPass(desk, to))) return sendMessage(desk, text, true);
  putBack(desk, text);
}

export async function sendMessage(desk: Desk, text: string, isAgain = false): Promise<void> {
  const to = target(desk);
  let pass: string | null = null;
  if (to?.isHeld) {
    const held = await holderPass(desk, to);
    if (!held) return putBack(desk, text);
    pass = held.pass;
  }
  converse(desk, (current) => ({ ...current, isBusy: true }));
  const attempt = { text, to, pass, isAgain, key: addLine(desk, text, to) };
  const posted = await postMessage(desk.server, messageFor(desk, attempt));
  answered(desk, attempt, posted);
}
