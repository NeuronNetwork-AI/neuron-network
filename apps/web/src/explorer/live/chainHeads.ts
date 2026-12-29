import type { Reading } from "../reading.ts";
import { resultOf } from "../rpc/client.ts";
import { parseHeads, parseSignatures } from "../rpc/parseAccount.ts";
import { parseNatural } from "../rpc/shapes.ts";
import { readable } from "../rpc/unreadable.ts";
import { HEAD_SLICE } from "../story/loadVocab.ts";
import type { LiveChain } from "./liveChain.ts";

export type ChainHeads = {
  readonly slot: number;
  readonly lastSlots: readonly number[];
  readonly heads: readonly (Uint8Array | null)[];
};

export async function readChainHeads(reading: Reading, chain: LiveChain): Promise<ChainHeads> {
  const sessions = chain.cast.flatMap(({ session }) => (session === undefined ? [] : [session]));
  const [slot, accounts, ...lasts] = await reading.rpc.batch([
    ["getSlot", [{ commitment: "confirmed" }]],
    ["getMultipleAccounts", [sessions, HEAD_SLICE]],
    ...sessions.map((session) => ["getSignaturesForAddress", [session, { limit: 1 }]] as const),
  ]);
  reading.check();
  if (slot && !slot.ok) throw slot.error;
  const heads = parseHeads(resultOf(accounts)) ?? [];
  const places = chain.cast.map(({ session }) => sessions.indexOf(session ?? ""));
  return {
    slot: readable(parseNatural(resultOf(slot)), "latest block"),
    heads: places.map((place) => heads[place] ?? null),
    lastSlots: places.map((place) => parseSignatures(resultOf(lasts[place]))?.[0]?.slot ?? -1),
  };
}
