import type { WaitingAsk } from "./asks/line.ts";
import type { Guest, Guests, Welcome, WelcomeStep } from "./ports.ts";
import type { CastVoice, GuestVoice, Voice } from "./voices.ts";
import type { LineKind } from "./words/line.ts";
import { chapterAsk, guestAnswered, guestArrives, guestSays, guestTalks, readerAsk, turnAsk } from "./words/prompts.ts";

const NARRATOR_EVERY = 3;

export type Addressee = { name: string; guest?: Guest };
export type GuestInTurn = { name: string; about: string; step: WelcomeStep | "in"; wallet: string; by: string | undefined };
export type AskInTurn = { id: string; by: string; text: string };
export type Plan = {
  n: number;
  starts: boolean;
  narrate: boolean;
  kind: LineKind;
  who: Voice;
  to: Addressee;
  question: string;
  asked: WaitingAsk | null;
  visit: Welcome | null;
  ask: AskInTurn | undefined;
  guest: GuestInTurn | undefined;
  name: string | undefined;
  seed: number;
  checked: boolean;
};
export type PlanParts = {
  n: number;
  seed: number;
  starts: boolean;
  chapter: number;
  chapterTurn: number;
  opening: string | null;
  sofar: string | null;
  last: Voice | null;
  cast: CastVoice[];
  narrator: Voice;
  narration: string[];
  nextNarration: () => number;
  asks: { pick: (ids: string[]) => WaitingAsk | null } | null;
  guests: Pick<Guests, "turn" | "playing"> | null;
  voiceFor: (guest: Guest) => GuestVoice;
};

const byWait = (n: number, seed: number) => (a: Voice, b: Voice): number => (a.spokeAt ?? -1) - (b.spokeAt ?? -1) || ((n + seed) % 2 ? 1 : -1);
const seedOf = (n: number, seed: number): number => (seed * 1000003 + n * 7919) >>> 0;

function someone<Someone>(found: Someone | undefined): Someone {
  if (found === undefined) throw new Error("the story needs at least two friends");
  return found;
}

function welcomeAsk({ step, guest, again }: Welcome, who: Voice, to: Addressee): string {
  if (step === "arrives") return guestArrives(guest);
  if (step === "speaks") return guestSays(guest, to, again);
  return guestAnswered(who, guest);
}

export function planTurn({ n, seed, starts, chapter, chapterTurn, opening, sofar, last, cast, narrator, narration, nextNarration, asks, guests, voiceFor }: PlanParts): Plan {
  const visit = guests && !starts ? guests.turn(chapter) : null;
  const playing = guests ? guests.playing(chapter).map(({ guest }) => voiceFor(guest)) : [];
  const speakers: Voice[] = [...cast, ...playing];
  const narrate = starts || (visit ? visit.step === "arrives" : chapterTurn % NARRATOR_EVERY === 0);
  const pool = (visit ? cast : speakers).filter((voice) => voice !== last).sort(byWait(n, seed));
  const askable = narrate ? [narrator.id] : pool.filter(({ guest }) => !guest).map(({ id }) => id);
  const asked = asks && !starts && !visit ? asks.pick(askable) : null;
  const newcomer = visit?.step === "speaks" ? voiceFor(visit.guest) : null;

  const speaker = (): Voice => {
    if (narrate) return narrator;
    return newcomer ?? someone(asked ? pool.find(({ id }) => id === asked.to) : pool[0]);
  };
  const who = speaker();

  const spokenTo = (): Addressee => {
    if (visit?.step === "answered") return { name: visit.guest.name };
    if (last && last !== who && (newcomer ? cast : speakers).some((voice) => voice === last)) return last;
    return someone(cast.find((voice) => voice !== who));
  };
  const to = spokenTo();
  const kind = narrate ? "narration" : "speech";

  const question = (): string => {
    if (starts) return chapterAsk(cast, opening, sofar, playing.map(({ guest }) => guest));
    if (visit) return welcomeAsk(visit, who, to);
    if (asked) return readerAsk(kind, who, asked.text);
    if (who.guest) return guestTalks(who.guest, to);
    return turnAsk(kind, who, to, narration, nextNarration());
  };

  const theirs = visit ? visit.guest : who.guest;
  return {
    n, starts, narrate, kind, who, to, question: question(), asked, visit,
    ask: asked ? { id: asked.id, by: asked.wallet, text: asked.text } : undefined,
    guest: theirs && { name: theirs.name, about: theirs.about, step: visit?.step ?? "in", wallet: theirs.wallet, by: theirs.by || undefined },
    name: who.guest && who.name,
    seed: seedOf(n, seed),
    checked: Boolean(asked || visit || playing.length),
  };
}
