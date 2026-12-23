import type { AskRules, FeedEvent, GuestRules } from "../feed/events.ts";
import { voiceName } from "../state/cast.ts";
import { capitalised } from "../state/numbers.ts";
import { restAskNote, say } from "./askNotes.ts";
import type { BarDesk } from "./BarDesk.ts";
import { checkMyCharacter, loadProfile } from "./loadProfile.ts";
import { linkTo } from "./note.ts";

const ASKED_FOR = "#character";

export function setAsks(desk: BarDesk, asks: AskRules | null): void {
  desk.change(asks ? { asks } : { asks, questionId: null });
  restAskNote(desk);
}

export function setGuests(desk: BarDesk, guests: GuestRules | null): void {
  const isOpening = guests !== null && desk.state().guests === null;
  const isAskedFor = location.hash === ASKED_FOR;
  desk.change({ guests, isJoinClosed: !guests && isAskedFor });
  if (!guests) desk.change({ profile: null });
  if (guests && desk.state().me) void loadProfile(desk);
  if (isOpening && isAskedFor) desk.requestFocus();
}

type Answered = Extract<FeedEvent, { readonly type: "pass" | "end" }>;

function closeQuestion(desk: BarDesk): void {
  desk.change({ questionId: null });
  restAskNote(desk);
}

function questionDone(desk: BarDesk, event: Answered): void {
  const { ask } = event;
  if (!ask || ask.id !== desk.state().questionId) return;
  const who = capitalised(voiceName(desk.cast(), event.who));
  if (event.type === "end") {
    closeQuestion(desk);
    const tx = `/explorer/?network=live#/tx/${event.promptTx}`;
    const link = linkTo("See the transaction that asked it", tx);
    return say(desk, `${who} answered your question. `, link, ".");
  }
  if (ask.isAskedAgain) {
    return say(desk, `${who} had nothing to say that time, so your question gets one more turn.`);
  }
  closeQuestion(desk);
  say(desk, `${who} had no answer for that one. You can ask again in a few minutes.`);
}

function turnBegan(desk: BarDesk, event: Extract<FeedEvent, { readonly type: "turn" }>): void {
  if (event.ask && event.ask.id === desk.state().questionId) {
    const who = capitalised(voiceName(desk.cast(), event.who));
    say(desk, `${who} is answering your question now.`);
  }
  if (event.guest) checkMyCharacter(desk);
}

export function barHears(desk: BarDesk, event: FeedEvent): void {
  if (event.type === "hello") {
    setAsks(desk, event.asks);
    setGuests(desk, event.guests);
  }
  if (event.type === "turn") turnBegan(desk, event);
  if (event.type === "pass" || event.type === "end") {
    questionDone(desk, event);
    if (event.guest) checkMyCharacter(desk);
  }
}
