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
  const [slot, heads, ...lasts] = await reading.rpc.batch([
    ["getSlot", [{ commitment: "confirmed" }]],
    ["getMultipleAccounts", [chain.cast.map((member) => member.session), HEAD_SLICE]],
    ...chain.cast.map(
      (member) => ["getSignaturesForAddress", [member.session, { limit: 1 }]] as const,
    ),
  ]);
  reading.check();
  if (slot && !slot.ok) throw slot.error;
  return {
    slot: readable(parseNatural(resultOf(slot)), "latest block"),
    heads: parseHeads(resultOf(heads)) ?? [],
    lastSlots: lasts.map((last) => parseSignatures(resultOf(last))?.[0]?.slot ?? -1),
  };
}
