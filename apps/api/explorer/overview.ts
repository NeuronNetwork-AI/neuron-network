import { LONGEST_HEAD_BYTES, OWNER, wordsSoFar } from "./account-bytes.ts";
import type { Ask, Call } from "./lookup.ts";
import type { ChainInfo } from "./schemas.ts";

const NODE_BATCH = 25;
const LATEST_BLOCKS = 60;
const SHORTEST_SESSION_HEAD_BYTES = 64;

export const OVERVIEW = {
  slot: { commitment: "confirmed" },
  head: { encoding: "base64", dataSlice: { offset: 0, length: LONGEST_HEAD_BYTES } },
  owner: { encoding: "base64", dataSlice: OWNER },
  newest: { limit: 1 },
  light: { transactionDetails: "signatures", rewards: false, maxSupportedTransactionVersion: 1 },
  full: { encoding: "json", transactionDetails: "full", rewards: false, maxSupportedTransactionVersion: 1 },
};

type Found = { call: Call; json: string };
type Overview = { changing: Found[]; blocks: Found[]; lineKey: string | null };
type OverviewParts = { ask: Ask; info: ChainInfo; isKept: (call: Call) => boolean; widthOfModel: () => Promise<number | null>; lineKeyRead: string | null };

export type Account = { data?: string[] } | null | undefined;
type Accounts = { value?: Account[] } | null;

function inBatches(calls: Call[]): Call[][] {
  return Array.from({ length: Math.ceil(calls.length / NODE_BATCH) }, (_, i) => calls.slice(i * NODE_BATCH, (i + 1) * NODE_BATCH));
}

async function readAll(ask: Ask, calls: Call[]): Promise<Found[]> {
  const answers = (await Promise.all(inBatches(calls).map(ask))).flat();
  return calls.flatMap((call, i) => {
    const answer = answers[i];
    return answer && "json" in answer && answer.json !== "null" ? [{ call, json: answer.json }] : [];
  });
}

const slotsOf = (first: number, last: number): number[] => Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);

export function headOf(account: Account): Buffer | null {
  const data = account?.data?.[0];
  return data ? Buffer.from(data, "base64") : null;
}

export async function readOverview({ ask, info, isKept, widthOfModel, lineKeyRead }: OverviewParts): Promise<Overview | null> {
  const sessions = info.cast.map(({ session }) => session);
  const [story] = sessions;
  const slotCall: Call = ["getSlot", [OVERVIEW.slot]];
  const headsCall: Call = ["getMultipleAccounts", [sessions, OVERVIEW.head]];
  const start = await readAll(ask, [
    slotCall,
    headsCall,
    ...[...new Set(sessions)].map((session): Call => ["getSignaturesForAddress", [session, OVERVIEW.newest]]),
    ["getAccountInfo", [story, OVERVIEW.owner]],
  ]);
  const slot = start.find(({ call }) => call === slotCall);
  if (!slot) return null;
  const newest = Number(slot.json);
  const oldest = Math.max(0, newest - LATEST_BLOCKS + 1);

  const wordsCall = async (): Promise<Call[]> => {
    const heads = start.find(({ call }) => call === headsCall);
    const head = heads && headOf((JSON.parse(heads.json) as Accounts)?.value?.[0]);
    if (!head || info.lane || new Set(sessions).size > 1) return [];
    const width = await widthOfModel();
    if (!width || head.length < SHORTEST_SESSION_HEAD_BYTES) return [];
    return [["getAccountInfo", [story, { encoding: "base64", dataSlice: wordsSoFar(head, width) }]]];
  };
  const missingBlocks = (slots: number[], detail: object): Call[] => slots.map((block): Call => ["getBlock", [block, detail]]).filter((call) => !isKept(call));

  const newestLineSlots = info.lane ? undefined : info.turns[0]?.slots;
  const lineKey = newestLineSlots ? String(newestLineSlots) : null;
  const lineCalls = newestLineSlots && lineKey !== lineKeyRead ? missingBlocks(slotsOf(...newestLineSlots), OVERVIEW.full) : [];
  const words = await wordsCall();
  const [changing, latest, ofLine] = await Promise.all([
    readAll(ask, [["getBlocks", [oldest, newest]], ...words]),
    readAll(ask, missingBlocks(slotsOf(oldest, newest), OVERVIEW.light)),
    readAll(ask, lineCalls),
  ]);
  const isLineWhole = lineKey !== null && ofLine.length === lineCalls.length;
  return { changing: [...start, ...changing], blocks: [...latest, ...ofLine], lineKey: isLineWhole ? lineKey : lineKeyRead };
}
