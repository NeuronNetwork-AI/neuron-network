import fs from "node:fs";
import { AppendLog, eachEntry } from "../append-log/index.ts";
import { Guests, sameSheet } from "./guests.ts";
import type { CharacterStatus, Listed, SavedGuests, Staying, StoryLine } from "./guests.ts";
import { ProfileError, Profiles } from "./profiles.ts";
import type { AskNoted, LoggedEntry, ProfileShown, SheetInput, SignedInput } from "./profiles.ts";
import { shareVisits } from "./sharing.ts";
import type { SharePost } from "./sharing.ts";

type PicksNoted = { type: string; wallet: string; lines: { pick: string }[] };
export type ProfilesParts = {
  file: string | null;
  asked: (add: (entry: AskNoted) => void) => void;
  picked: (add: (entry: PicksNoted) => void) => void;
  cast: { id: string; name: string }[];
  loves: string[];
  chain: string;
  chainNo: () => number;
  chapterAt: () => string;
  turnMs: () => number;
  saved: SavedGuests | null | undefined;
  site: string;
  fonts: string;
  emit: (event: { type: "readers"; readers: Listed[] } | { type: "guest"; waiting: number }) => void;
  log?: (line: string) => void;
};
export type CharacterVisit = {
  state: CharacterStatus["state"];
  staying?: true | undefined;
  ahead?: number | undefined;
  wait?: number | null | undefined;
  lines?: StoryLine[] | undefined;
  was?: string | undefined;
  again?: number | undefined;
};
export type ReadersProfile = ProfileShown & { share?: SharePost | undefined; visit: CharacterVisit | null };
export type MessageToSign = { sign: string };
export type SavedProfile = { ok: true; id: string; profile: ReadersProfile };
export type StoryGuests = {
  waiting: () => number;
  listing: () => Listed[];
  announce: () => void;
  staying: (wallet: string) => Staying | null;
  toJSON: () => SavedGuests;
} & Pick<Guests, "turn" | "playing" | "wrote" | "passed" | "noteLine" | "saidOf">;
export type OpenProfiles = {
  prepare: (body: SheetInput, client?: string) => MessageToSign;
  submit: (body: SignedInput, client?: string) => SavedProfile;
  get: (wallet: string) => ReadersProfile | null;
  page: (wallet: string, n: number | null) => string;
  card: (wallet: string, n: number) => Promise<Buffer | null>;
  noteAsk: (entry: AskNoted) => void;
  notePicks: (wallet: string, lines: { pick: string }[]) => void;
  info: () => ReturnType<Guests["options"]> & ReturnType<Profiles["options"]> & { waiting: number };
  status: () => { profiles: number; waiting: number; staying: number; sent: number; pictures: boolean; record: { bytes: number; head: string | null } | null };
  reset: (nextChain: string) => void;
  guests: StoryGuests;
};

export function openProfiles({ file, asked, picked, cast, loves, chain, chainNo, chapterAt, turnMs, saved, site, fonts, emit, log = (m) => console.error(m) }: ProfilesParts): OpenProfiles {
  let record: AppendLog | null = null;
  const keep = (entry: object): void => {
    if (record) record.add({ ...entry, chain: chainNo() });
  };
  const guests = new Guests({
    cast,
    loves,
    // A character's welcome goes on its wallet's profile, and into the log. So does every
    // line it says after that, while it stays in the story, and its leaving.
    onEnd: (v) => {
      profiles.noteVisit(v);
      keep({ type: "visit", wallet: v.wallet, name: v.name, about: v.about, lines: v.lines, ended: v.ended });
    },
    onLine: (l) => {
      const said = { wallet: l.wallet, name: l.name, n: l.n, line: l.line, at: chapterAt() };
      profiles.noteSaid(said);
      keep({ type: "said", ...said });
    },
    onLeave: (l) => keep({ type: "left", wallet: l.wallet, name: l.name, why: l.why, said: l.said }),
  });
  const profiles = new Profiles({ line: guests, chain });

  const readBack = () => {
    try {
      if (file) {
        record = new AppendLog(file);
        if (fs.existsSync(file)) eachEntry(file, (e) => profiles.addLogged(e as LoggedEntry));
      } else log("profiles last only until this stops: there is no place to keep them (TERMINAL_STATE)");
      // What each wallet did before: its questions and its picks, from their own logs.
      asked((e) => profiles.noteAsk(e));
      picked((e) => { if (e.type === "picks") profiles.notePicks(e.wallet, e.lines); });
    } catch (e) {
      log(`the profiles' log couldn't be read: ${file}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const bringBack = () => {
    if (guests.restore(saved)) return;
    // A state saved before characters stayed: the characters welcomed then come back into
    // the story, the ones still on their reader's profile.
    const back: string[] = [];
    for (const d of saved?.done || []) {
      const p = profiles.get(d.wallet);
      if (p && p.character && p.character.name === d.name && guests.stay(d.wallet, p.character, p.name, d.ended)) back.push(d.name);
    }
    if (back.length) log(`readers' characters stay in the story now: ${back.join(", ")} came back`);
  };

  readBack();
  bringBack();
  const sharing = shareVisits({ site, fonts, visitAt: (wallet, n) => profiles.visitAt(wallet, n), log });

  // How long a turn has been taking, pause included, so a reader can be told about how long
  // the wait is. Unknown until a turn has been written.
  const waitFor = (turns: number | null): number | null => (turns === null || !turnMs() ? null : Math.max(10, Math.ceil((turns * turnMs()) / 10_000) * 10));

  /** A wallet's profile for the pages: what profiles.ts holds, and where its character is. */
  const visitOf = (s: CharacterStatus): CharacterVisit => {
    if (s.state === "waiting") return { state: s.state, ahead: s.ahead, wait: waitFor(s.turns) };
    if (s.state === "now") return { state: s.state, staying: s.staying, lines: s.lines };
    return { state: s.state, lines: s.last?.lines, was: s.last?.name, again: s.again };
  };
  const profileOf = (wallet: string): ReadersProfile | null => {
    const p = profiles.get(wallet);
    return p && shown(p);
  };
  const shown = (p: ProfileShown): ReadersProfile => {
    const { wallet } = p;
    return { ...p, share: sharing.post(wallet), visit: p.character ? visitOf(guests.status(wallet)) : null };
  };

  // The pages are told when the readers' characters in the story change: one comes in, is
  // welcomed, leaves or is renamed by its reader, or a new chapter changes who plays. Their
  // lines are counted on each line's own event (`guest.said`).
  let announced = "";
  const announce = () => {
    const readers = guests.listing();
    const now = JSON.stringify(readers.map((r) => [r.wallet, r.name, r.by, r.playing, Boolean(r.arriving)]));
    if (now === announced) return;
    announced = now;
    emit({ type: "readers", readers });
  };

  const submit = (body: SignedInput, client?: string): SavedProfile => {
    // Counted only once it's in the log, where there is one: the log is what the profiles are.
    const entry = profiles.check(body, client);
    if (record && !record.add(entry)) throw new ProfileError("down", "Your profile couldn't be saved just now. Send it again in a minute.", { status: 503 });
    const p = profiles.apply(entry);
    const here = guests.staying(entry.wallet);
    if (entry.visit) {
      // Its character in the story, if it has one there, leaves: the new one comes in.
      guests.join(entry.wallet, p.character, p.name);
      emit({ type: "guest", waiting: guests.waiting });
    } else if (here && !sameSheet(here.guest, p.character)) {
      // Changed and not sent in: the character in the story is no longer this reader's.
      guests.leave(entry.wallet, "changed");
    } else if (here) here.guest.by = p.name || null;
    announce();
    return { ok: true, id: entry.id, profile: shown(profiles.shown(entry.wallet, p)) };
  };

  return {
    prepare: (body, client) => ({ sign: profiles.prepare(body, client) }),
    submit,
    get: profileOf,
    page: sharing.page,
    card: sharing.card,
    noteAsk: (entry) => profiles.noteAsk(entry),
    notePicks: (wallet, lines) => profiles.notePicks(wallet, lines),
    info: () => ({ ...guests.options(), ...profiles.options(), waiting: guests.waiting }),
    status: () => ({ profiles: profiles.count, waiting: guests.waiting, staying: guests.present.length, sent: guests.sent, pictures: sharing.pictures(), record: record ? record.info() : null }),
    reset: (nextChain) => { profiles.chain = nextChain; },
    guests: {
      waiting: () => guests.waiting,
      listing: () => guests.listing(),
      announce,
      staying: (wallet) => guests.staying(wallet),
      turn: (chapter) => guests.turn(chapter),
      playing: (chapter) => guests.playing(chapter),
      wrote: (line) => guests.wrote(line),
      passed: () => guests.passed(),
      noteLine: (wallet, line) => guests.noteLine(wallet, line),
      saidOf: (wallet) => guests.saidOf(wallet),
      toJSON: () => guests.toJSON(),
    },
  };
}
