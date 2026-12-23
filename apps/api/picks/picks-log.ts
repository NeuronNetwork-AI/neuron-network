import { Picks } from "./picks.ts";
import type { DealInput, DealtSheet, LoggedSheet, OpenSheet, PicksInfo, PrepareInput, SavedPicks, SignedLine, SignedSheet, SubmitInput } from "./picks.ts";
import { PickError } from "./refusals.ts";
import { HELD_BYTES } from "./story-lines.ts";
import type { CastMember, StoryEntry } from "./story-lines.ts";

export type LogInfo = { bytes: number; head: string | null };
export type PicksLog = { add: (entry: { type: "picks" } & SignedSheet) => boolean; info: () => LogInfo };
export type PicksSources = {
  log: PicksLog;
  logged: (add: (entry: LoggedSheet) => void) => void;
  story: (add: (entry: StoryEntry, hash: string) => void, tailBytes: number) => void;
  cast: CastMember[];
  chain: string;
  saved: SavedPicks | null | undefined;
  onTaken: (wallet: string, lines: SignedLine[]) => void;
};

export type MessageToSign = { sign: string };
export type TakenSheet = { ok: true; id: string } & PicksInfo;
export type OpenPicks = {
  deal: (body: DealInput, client: string) => DealtSheet;
  prepare: (body: PrepareInput) => MessageToSign;
  submit: (body: SubmitInput) => TakenSheet;
  addLine: (entry: StoryEntry, hash: string) => void;
  reset: (chain: string) => void;
  info: () => PicksInfo;
  record: () => LogInfo;
  toJSON: () => { open: OpenSheet[] };
};

export function openPicks({ log, logged, story, cast, chain, saved, onTaken }: PicksSources): OpenPicks {
  const picks = new Picks({ cast, chain, now: Date.now, random: Math.random });
  story((entry, hash) => picks.addLine(entry, hash), HELD_BYTES);
  logged((entry) => picks.addLogged(entry));
  picks.restore(saved);
  return {
    deal: (body, client) => picks.deal(body, client),
    prepare: (body) => ({ sign: picks.prepare(body) }),
    submit: (body) => {
      const sheet = picks.submit(body);
      if (!log.add({ type: "picks", ...sheet })) throw new PickError("down");
      picks.taken(sheet);
      onTaken(sheet.wallet, sheet.lines);
      return { ok: true, id: sheet.id, ...picks.info() };
    },
    addLine: (entry, hash) => picks.addLine(entry, hash),
    reset: (nextChain) => picks.reset(nextChain),
    info: () => picks.info(),
    record: () => log.info(),
    toJSON: () => picks.toJSON(),
  };
}
