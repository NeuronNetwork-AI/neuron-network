import type { CachedBlock, Reading } from "../reading.ts";
import { MAX_TX_VERSION, resultOf } from "../rpc/client.ts";
import { parseBlock } from "../rpc/parseBlock.ts";
import { parseNatural } from "../rpc/shapes.ts";
import { parseEach } from "../../server/parseFields.ts";

const KEPT_BEHIND = 400;

const signaturesOf = (slot: number) =>
  [
    "getBlock",
    [
      slot,
      {
        transactionDetails: "signatures",
        rewards: false,
        maxSupportedTransactionVersion: MAX_TX_VERSION,
      },
    ],
  ] as const;

async function slotsUpTo(reading: Reading, slot: number, count: number): Promise<number[]> {
  try {
    const result = await reading.rpc.call("getBlocks", [Math.max(0, slot - count + 1), slot]);
    return parseEach(result, parseNatural) ?? [];
  } catch {
    return [];
  }
}

async function fetchMissing(reading: Reading, missing: readonly number[]): Promise<void> {
  const got = await reading.rpc.batch(missing.map(signaturesOf));
  reading.check();
  missing.forEach((slot, i) => {
    const block = parseBlock(resultOf(got[i]));
    if (!block) return;
    reading.caches.blocks.set(slot, {
      slot,
      time: block.blockTime,
      transactions: block.signatures.length,
      answers: block.neuron === "none" ? 0 : block.neuron.answers.length,
    });
  });
}

export async function recentBlocks(
  reading: Reading,
  slot: number,
  count: number,
): Promise<CachedBlock[]> {
  const slots = await slotsUpTo(reading, slot, count);
  const { blocks } = reading.caches;
  const missing = slots.filter((each) => !blocks.has(each));
  if (missing.length > 0) await fetchMissing(reading, missing);
  for (const kept of blocks.keys()) if (kept < slot - KEPT_BEHIND) blocks.delete(kept);
  return slots.map((each) => blocks.get(each)).filter((block) => block !== undefined);
}
