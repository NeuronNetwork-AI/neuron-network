import { num, plural } from "../format/numbers.ts";
import { turnAt, whoseTurn } from "../live/turns.ts";
import type { LiveChain } from "../live/liveChain.ts";
import type { CastMember } from "../live/parseInfo.ts";
import type { Turn } from "../live/parseTurn.ts";
import type { CachedBlock } from "../reading.ts";
import type { LiveRead } from "../session/liveRead.ts";

export type Spotted = {
  readonly block: CachedBlock;
  readonly size: number;
  readonly turn: Turn | undefined;
  readonly isNow: boolean;
};

export type Activity = {
  readonly blocks: readonly Spotted[];
  readonly writer: CastMember | undefined;
  readonly last: Turn | undefined;
};

export function activityOf(chain: LiveChain, read: LiveRead): Activity {
  const { last, lastEnd, active, inProgress } = whoseTurn(chain, read.lastSlots);
  const blocks = (read.blocks ?? []).map((block) => {
    const size = block.transactions + (chain.lane ? block.answers : 0);
    const turn = size > 0 ? turnAt(chain, block.slot) : undefined;
    const isNow = block.transactions > 0 && block.slot > lastEnd;
    return { block, size, turn, isNow };
  });
  return { blocks, writer: inProgress ? chain.cast[active] : undefined, last };
}

export type Bar = {
  readonly slot: number;
  readonly cls: string;
  readonly height: number;
  readonly title: string;
};

function barClass({ block, size, turn, isNow }: Spotted, lane: boolean): string {
  if (size === 0) return "is-empty";
  if (lane && block.answers > 0) return "is-answer";
  return !turn && isNow ? "is-now" : "";
}

function barWords(
  { block, size, turn, isNow }: Spotted,
  lane: boolean,
  writer: CastMember | undefined,
): string {
  if (size === 0) return "the pause between lines";
  if (turn) {
    return lane && block.answers > 0 ? `the answer to ${turn.name}'s line` : `${turn.name}'s line`;
  }
  if (!isNow) return "";
  return writer ? `${writer.name}, writing now` : "a new line, starting now";
}

export function barsOf({ blocks, writer }: Activity, lane: boolean): Bar[] {
  const largest = Math.max(1, ...blocks.map((each) => each.size));
  return blocks.map((each) => {
    const { slot, transactions, answers } = each.block;
    const what = barWords(each, lane, writer);
    const counts = `Block ${num(slot)} · ${plural(transactions, "transaction")}`;
    const answered = lane ? ` · ${plural(answers, "answer")}` : "";
    return {
      slot,
      cls: barClass(each, lane),
      height: Math.max(2, Math.round((each.size / largest) * 100)),
      title: `${counts}${answered}${what ? ` · ${what}` : ""}`,
    };
  });
}

export type Rates = { readonly blocks: string; readonly transactions: string };

export function ratesOf({ blocks }: Activity): Rates {
  const times = blocks.flatMap(({ block }) => (block.time ? [block.time] : []));
  const span = times.length > 1 ? (times.at(-1) ?? 0) - (times[0] ?? 0) : 0;
  const perMinute = (count: number) =>
    span > 0 ? `about ${num(Math.round((count / span) * 60))}` : "—";
  const sent = blocks.slice(1).reduce((sum, each) => sum + each.block.transactions, 0);
  return { blocks: perMinute(blocks.length - 1), transactions: perMinute(sent) };
}
