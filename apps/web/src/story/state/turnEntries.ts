import { shortAddress } from "../../wallet/address.ts";
import type { Ask, Guest, Turn } from "../feed/events.ts";
import { nameOf } from "./cast.ts";
import type { LineEntry, NewEntry } from "./logEntries.ts";
import type { CastMember } from "./storyState.ts";

export type Viewer = {
  readonly me: string | null;
  readonly isNew: boolean;
};

export function askerEntry(
  turn: Turn,
  ask: Ask,
  cast: readonly CastMember[] | null,
  { me, isNew }: Viewer,
): NewEntry {
  const who = me && ask.by === me ? "You" : shortAddress(ask.by);
  const body =
    turn.kind === "narration"
      ? `tells the narrator, "${ask.text}"`
      : `asks ${nameOf(cast, turn.who)}, "${ask.text}"`;
  return { kind: "asker", who, wallet: null, body, isNew };
}

function senderName(guest: Guest, me: string | null): string {
  if (me && guest.wallet === me) return "You";
  if (guest.by) return guest.by;
  return guest.wallet ? shortAddress(guest.wallet) : "A reader";
}

export function arrivalEntry(guest: Guest, { me, isNew }: Viewer): NewEntry {
  const who = senderName(guest, me);
  const verb = who === "You" ? "send" : "sends";
  const body = `${verb} in ${guest.name}, ${guest.about}`;
  return { kind: "asker", who, wallet: guest.wallet, body, isNew };
}

function voiceOf(turn: Turn, cast: readonly CastMember[] | null): string {
  if (turn.kind === "narration") return "dim";
  const member = cast?.find((candidate) => candidate.id === turn.who);
  if (member) return member.color;
  return turn.who === "guest" ? "guest" : "dim";
}

export function isReaderSpeaking(turn: Turn): boolean {
  return turn.kind !== "narration" && turn.guest !== null && turn.who === "guest";
}

export function lineEntry(
  turn: Turn,
  cast: readonly CastMember[] | null,
  isNew: boolean,
): Omit<LineEntry, "key"> {
  const isStory = turn.kind === "narration";
  const { guest } = turn;
  return {
    kind: "line",
    isStory,
    isSpeech: turn.kind === "speech",
    voice: voiceOf(turn, cast),
    name: isStory ? "Narrator" : (turn.name ?? nameOf(cast, turn.who)),
    title: guest && isReaderSpeaking(turn) ? `${guest.name}, ${guest.about}` : null,
    isNew,
    phase: "writing",
    raw: "",
    body: "",
    txs: 0,
    work: null,
    meta: null,
  };
}
