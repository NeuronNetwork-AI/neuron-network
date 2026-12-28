import fs from "node:fs";
import { AppendLog, eachEntry } from "../append-log/index.ts";
import type { AskNoted, PickedLine } from "./activity.ts";
import { Guests } from "./guests.ts";
import type { GuestInStory, GuestOptions, GuestTurn, ListedGuest, SavedGuests, StoryLine, WrittenLine } from "./guests.ts";
import { Profiles } from "./profiles.ts";
import type { LineNoted, LoggedProfile, ProfileShown, SheetInput, SignedInput, VisitNoted } from "./profiles.ts";
import { ProfileError } from "./refusals.ts";
import { shareVisits } from "./sharing.ts";
import type { SharePost } from "./sharing.ts";
import { shownVisit } from "./shown-visit.ts";
import type { ShownVisit } from "./shown-visit.ts";

type LoggedEntry = ({ type: "profile"; at?: string | null } & Partial<LoggedProfile> & Pick<LoggedProfile, "wallet" | "signature">) | ({ type: "visit" } & Omit<VisitNoted, "lines"> & Partial<VisitNoted>) | ({ type: "said" } & LineNoted) | { type: "left" };
type LoggedPicks = { type: string; wallet: string; lines?: (PickedLine | null)[] | null };
type StoryNews = { type: "readers"; readers: ListedGuest[] } | { type: "guest"; waiting: number };
type ProfilesSources = {
  file: string | null;
  asked: (add: (entry: AskNoted) => void) => void;
  picked: (add: (entry: LoggedPicks) => void) => void;
  cast: { id: string; name: string }[];
  loves: string[];
  chain: string;
  chainNo: () => number;
  chapterAt: () => string;
  turnMs: () => number;
  saved: SavedGuests | null | undefined;
  site: string;
  fonts: string;
  emit: (news: StoryNews) => void;
  log?: (line: string) => void;
};

type ReadersProfile = ProfileShown & { share?: SharePost | undefined; visit: ShownVisit | null };
export type MessageToSign = { sign: string };
export type SavedProfile = { ok: true; id: string; profile: ReadersProfile };
type StoryGuests = {
  waiting: () => number;
  listing: () => ListedGuest[];
  announce: () => void;
  staying: (wallet: string) => GuestInStory | null;
  turn: (chapter: number) => GuestTurn | null;
  playing: (chapter: number) => GuestInStory[];
  wrote: (line: WrittenLine) => void;
  passed: () => void;
  noteLine: (wallet: string, line: WrittenLine) => void;
  saidOf: (wallet: string) => number;
  toJSON: () => SavedGuests;
};
type ProfilesInfo = GuestOptions & { displayMin: number; displayMax: number; count: number; waiting: number };
type ProfilesStatus = { profiles: number; waiting: number; staying: number; sent: number; pictures: boolean; record: { bytes: number; head: string | null } | null };
export type OpenProfiles = {
  prepare: (body: SheetInput, client: string) => MessageToSign;
  submit: (body: SignedInput, client: string) => SavedProfile;
  get: (wallet: string) => ReadersProfile | null;
  page: (wallet: string, turn: number | null) => string;
  card: (wallet: string, turn: number) => Promise<Buffer | null>;
  noteAsk: (entry: AskNoted) => void;
  notePicks: (wallet: string, lines: PickedLine[]) => void;
  info: () => ProfilesInfo;
  status: () => ProfilesStatus;
  reset: (nextChain: string) => void;
  guests: StoryGuests;
};

const hasWallet = (entry: object | null): boolean => typeof entry === "object" && entry !== null && "wallet" in entry && typeof entry.wallet === "string";

const listIn = <Item>(value: Item[] | null | undefined): Item[] => (Array.isArray(value) ? value : []);
const isWholeLine = (line: Partial<StoryLine> | null): line is StoryLine => typeof line?.line === "string" && typeof line.n === "number";

function readEntry(profiles: Profiles, entry: LoggedEntry): void {
  if (entry.type === "profile" && entry.character) profiles.apply({ ...entry, name: (typeof entry.name === "string" && entry.name) || null, character: entry.character }, entry.at ?? undefined);
  if (entry.type === "visit") profiles.noteVisit({ ...entry, lines: listIn(entry.lines).filter(isWholeLine) });
  if (entry.type === "said" && typeof entry.line === "string") profiles.noteSaid(entry);
}

function announcer(guests: Guests, emit: (news: StoryNews) => void): () => void {
  let announced = "";
  return () => {
    const readers = guests.listing();
    const now = JSON.stringify(readers.map(({ wallet, name, by, playing, arriving }) => [wallet, name, by, playing, arriving]));
    if (now === announced) return;
    announced = now;
    emit({ type: "readers", readers });
  };
}

export function openProfiles({ file, asked, picked, cast, loves, chain, chainNo, chapterAt, turnMs, saved, site, fonts, emit, log = console.error }: ProfilesSources): OpenProfiles {
  let record: AppendLog | null = null;
  const keep = (entry: object): void => void record?.add({ ...entry, chain: chainNo() });
  const guests = new Guests({
    castNames: cast.map(({ name }) => name),
    loves,
    now: Date.now,
    onWelcomed: (welcome) => {
      profiles.noteVisit(welcome);
      keep({ type: "visit", ...welcome });
    },
    onSaid: (line) => {
      const said = { ...line, at: chapterAt() };
      profiles.noteSaid(said);
      keep({ type: "said", ...said });
    },
    onLeft: ({ wallet, name, why, said }) => keep({ type: "left", wallet, name, why, said }),
  });
  const profiles = new Profiles({ guests, chain, now: Date.now });
  const announce = announcer(guests, emit);

  const readLogs = (): void => {
    if (file) {
      record = new AppendLog(file);
      if (fs.existsSync(file)) eachEntry(file, (entry) => hasWallet(entry) && readEntry(profiles, entry as LoggedEntry));
    } else log("profiles last only until this stops: there is no place to keep them (TERMINAL_STATE)");
    asked((entry) => hasWallet(entry) && profiles.activity.noteAsk(entry));
    picked((entry) => hasWallet(entry) && entry.type === "picks" && profiles.activity.notePicks(entry.wallet, listIn(entry.lines).filter((line) => line !== null)));
  };

  const bringBackWelcomed = ({ done }: SavedGuests): void => {
    const back = (done ?? []).filter(({ wallet, name, ended }) => {
      const profile = profiles.get(wallet);
      return profile?.character?.name === name && guests.bringBack({ wallet, character: profile.character, by: profile.name, since: ended });
    });
    if (back.length) log(`readers' characters stay in the story now: ${back.map(({ name }) => name).join(", ")} came back`);
  };

  try {
    readLogs();
  } catch (error) {
    log(`the profiles' log couldn't be read: ${file}: ${error instanceof Error ? error.message : error}`);
  }
  if (saved) guests.restore(saved);
  if (saved && !saved.present) bringBackWelcomed(saved);
  const sharing = shareVisits({ site, fonts, visits: profiles, log });

  const withVisit = (profile: ProfileShown): ReadersProfile => ({
    ...profile,
    share: sharing.post(profile.wallet),
    visit: profile.character && shownVisit(guests.status(profile.wallet), turnMs()),
  });

  return {
    prepare: (body, client) => ({ sign: profiles.prepare(body, client) }),
    submit: (body, client) => {
      const signed = profiles.check(body, client);
      if (record && !record.add(signed)) throw new ProfileError("down", "Your profile couldn't be saved just now. Send it again in a minute.");
      const { wallet, visit } = signed;
      const { name, character } = profiles.apply(signed);
      if (visit) {
        guests.join(wallet, character, name);
        emit({ type: "guest", waiting: guests.waiting });
      } else guests.profileChanged(wallet, character, name);
      announce();
      return { ok: true, id: signed.id, profile: withVisit(profiles.shown(wallet)) };
    },
    get: (wallet) => {
      const profile = profiles.get(wallet);
      return profile && withVisit(profile);
    },
    page: sharing.page,
    card: sharing.picture,
    noteAsk: (entry) => profiles.activity.noteAsk(entry),
    notePicks: (wallet, lines) => profiles.activity.notePicks(wallet, lines),
    info: () => ({ ...guests.options, ...profiles.options, waiting: guests.waiting }),
    status: () => ({ profiles: profiles.options.count, ...guests.counts, pictures: sharing.hasPictures(), record: record?.info() ?? null }),
    reset: (nextChain) => {
      profiles.chain = nextChain;
    },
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
