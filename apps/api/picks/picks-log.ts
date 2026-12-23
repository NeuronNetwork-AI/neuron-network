import { PickError, Picks } from "./picks.ts";
import type { CastMember, DealInput, DealtSheet, LoggedSheet, OpenSheet, PicksInfo, PrepareInput, SavedPicks, SignedLine, SignedSheet, StoryEntry, SubmitInput } from "./picks.ts";

const STORY_LINE_BYTES = 2048;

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
  const picks = new Picks({ cast, chain });
  story((entry, hash) => picks.addLine(entry, hash), picks.limits.window * STORY_LINE_BYTES);
  logged((entry) => picks.addLogged(entry));
  picks.restore(saved);
  return {
    deal: (body, client) => picks.deal(body, client),
    prepare: (body) => ({ sign: picks.prepare(body) }),
    submit: (body) => {
      const sheet = picks.submit(body);
      if (!log.add({ type: "picks", ...sheet })) throw new PickError("down", "Your picks couldn't be saved just now. Send them again in a minute.", { status: 503 });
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
