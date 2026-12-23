import { isCount, isText } from "../../server/parseFields.ts";
import type { JsonRecord } from "../../server/records.ts";
import type { ConnectedWallet } from "../../wallet/wallet.ts";
import { voiceName } from "../state/cast.ts";
import { capitalised } from "../state/numbers.ts";
import { restAskNote, say } from "./askNotes.ts";
import type { BarDesk } from "./BarDesk.ts";
import { signedSend } from "./signedSend.ts";
import type { SendResult } from "./signedSend.ts";

const NOT_TAKING = "The story isn't taking questions right now.";
const UNREADABLE = `${NOT_TAKING} Try again in a minute.`;
const NOT_SIGNED = "Nothing was sent, because the wallet didn't sign the question.";
const NOT_THROUGH = "The question didn't go through. Check your connection and send it again.";
const APPROVE = "Approve the message in your wallet. It's free and moves no funds.";
const GIVE_UP_MS = 6 * 60_000;

export type Question = {
  readonly to: string;
  readonly text: string;
  readonly onSent: () => void;
};

function send(desk: BarDesk, me: ConnectedWallet, { to, text }: Question) {
  return signedSend({
    server: desk.server,
    path: "/feed/ask",
    me,
    sheet: { wallet: me.address, to, text },
    unreadable: UNREADABLE,
    askToApprove: () => say(desk, APPROVE),
  });
}

function giveUpLater(desk: BarDesk, id: string): void {
  setTimeout(() => {
    if (desk.state().questionId !== id) return;
    desk.change({ questionId: null });
    restAskNote(desk);
  }, GIVE_UP_MS);
}

function inLineText(desk: BarDesk, { to, ahead }: JsonRecord): string {
  const who = capitalised(voiceName(desk.cast(), isText(to) ? to : ""));
  if (isCount(ahead) && ahead > 0) {
    return `Your question is in line, with ${ahead} ahead of it. ${who} answers on a turn of their own.`;
  }
  return `Your question is in line. ${who} answers on their next turn.`;
}

function finish(desk: BarDesk, result: SendResult, onSent: () => void): void {
  if (result.kind === "unsigned") return say(desk, NOT_SIGNED);
  if (result.kind === "refused") return say(desk, result.reason || NOT_TAKING);
  const id = String(result.answer["id"]);
  desk.change({ questionId: id });
  giveUpLater(desk, id);
  onSent();
  say(desk, inLineText(desk, result.answer));
}

export async function askQuestion(desk: BarDesk, question: Question): Promise<void> {
  const { me, asks, isSending, questionId } = desk.state();
  if (!me || !asks || isSending || questionId) return;
  if (!question.text) return say(desk, "Write your question first.");
  desk.change({ isSending: true });
  try {
    finish(desk, await send(desk, me, question), question.onSent);
  } catch {
    say(desk, NOT_THROUGH);
  } finally {
    desk.change({ isSending: false });
  }
}
