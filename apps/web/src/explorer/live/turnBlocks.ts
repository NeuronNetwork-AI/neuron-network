import type { Reading } from "../reading.ts";
import { MAX_TX_VERSION, resultOf } from "../rpc/client.ts";
import type { RpcAnswer } from "../rpc/client.ts";
import { parseBlock } from "../rpc/parseBlock.ts";
import type { Block } from "../rpc/parseBlock.ts";
import { isNatural } from "../rpc/shapes.ts";
import type { Phases } from "./phaseTypes.ts";
import type { Turn } from "./parseTurn.ts";

export type SlotBlock = { readonly slot: number; readonly block: Block | null };

export const fullBlock = (slot: number) =>
  [
    "getBlock",
    [
      slot,
      {
        encoding: "json",
        transactionDetails: "full",
        rewards: false,
        maxSupportedTransactionVersion: MAX_TX_VERSION,
      },
    ],
  ] as const;

function blockIn(answer: RpcAnswer | undefined): Block | null {
  return parseBlock(resultOf(answer));
}

export async function turnPhasesFrom(
  reading: Reading,
  turn: Turn,
  lastSlot: number,
  group: (blocks: readonly SlotBlock[]) => Phases,
): Promise<Phases> {
  const key = `${reading.chain?.chain}:${turn.n}`;
  const kept = reading.caches.turns.get(key);
  if (kept) return kept;
  const [first] = turn.slots ?? [lastSlot + 1];
  const slots = Array.from({ length: Math.max(0, lastSlot - first + 1) }, (_, i) => first + i);
  const [tip, ...got] = await reading.rpc.batch([
    ["getSlot", [{ commitment: "confirmed" }]],
    ...slots.map(fullBlock),
  ]);
  reading.check();
  const blocks = slots.map((slot, i) => ({ slot, block: blockIn(got[i]) }));
  const phases = group(blocks);
  const reached = resultOf(tip);
  if (isNatural(reached) && reached >= lastSlot && blocks.every(({ block }) => block)) {
    keepTurn(reading, key, phases);
  }
  return phases;
}

function keepTurn({ caches }: Reading, key: string, phases: Phases): void {
  caches.turns.set(key, phases);
  for (const old of [...caches.turns.keys()].slice(0, -8)) caches.turns.delete(old);
}
