import type { LiveChain } from "./liveChain.ts";
import type { CastMember } from "./parseInfo.ts";
import type { Turn } from "./parseTurn.ts";

export const tailOf = (chain: LiveChain | undefined) => (chain?.shared ? 0 : 2);

export function turnAt(chain: LiveChain | undefined, slot: number): Turn | undefined {
  if (!chain) return undefined;
  const tail = tailOf(chain);
  return chain.turns.find(
    ({ slots }) => slots !== undefined && slot >= slots[0] && slot <= slots[1] + tail,
  );
}

export function speaker(
  chain: LiveChain | undefined,
  key: string | undefined,
): CastMember | undefined {
  return chain?.bySession.get(key ?? "");
}

export type WhoseTurn = {
  readonly last: Turn | undefined;
  readonly lastEnd: number;
  readonly active: number;
  readonly inProgress: boolean;
};

export function whoseTurn(chain: LiveChain, lastSlots: readonly number[] = []): WhoseTurn {
  const [last] = chain.turns;
  const lastEnd = last?.slots ? last.slots[1] + tailOf(chain) : -1;
  const { now } = chain;
  const who = now === "unsaid" ? undefined : now.who;
  const active = chain.shared
    ? chain.cast.findIndex((member) => member.id === who)
    : lastSlots.indexOf(Math.max(...lastSlots));
  const written = chain.shared
    ? now !== "unsaid" && now.n > (last?.n ?? 0)
    : (lastSlots[active] ?? -1) > lastEnd;
  return { last, lastEnd, active, inProgress: active >= 0 && written };
}
