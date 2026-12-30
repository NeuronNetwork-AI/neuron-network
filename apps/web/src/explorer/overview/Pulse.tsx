import { createElement, useState } from "react";
import type { CSSProperties } from "react";
import { num } from "../format/numbers.ts";
import { ago } from "../format/time.ts";
import type { LiveChain } from "../live/liveChain.ts";
import { Stat } from "../parts/Stat.tsx";
import { useAround } from "../parts/surroundings.ts";
import { Sk, Wait } from "../parts/waiting.tsx";
import type { LiveRead } from "../session/liveRead.ts";
import { barsOf, ratesOf } from "./blocks.ts";
import type { Activity, Bar } from "./blocks.ts";
import { Chart, SK_BARS } from "./Chart.tsx";

type PulseProps = {
  readonly chain: LiveChain;
  readonly read: LiveRead;
  readonly activity: Activity;
};

function Coming({ failed }: { readonly failed: boolean }) {
  return failed ? <span className="muted">—</span> : <Sk width="5ch" />;
}

function LinesStat({ chain }: { readonly chain: LiveChain }) {
  if (chain.turnsOnChain !== undefined) {
    return (
      <Stat name="Lines on this chain" hint="the story carries on across chains">
        {num(chain.turnsOnChain)}
      </Stat>
    );
  }
  return (
    <Stat name="Lines so far" hint="counting every chain">
      {num(chain.cast.reduce((sum, member) => sum + member.lines, 0))}
    </Stat>
  );
}

function Numbers({ chain, read, activity }: PulseProps) {
  const rates = ratesOf(activity);
  const coming = <Coming failed={Boolean(read.failed)} />;
  return (
    <dl className="stats-grid">
      <Stat name="Latest block" hint={`chain #${chain.chain}`}>
        {read.slot === undefined ? coming : num(read.slot)}
      </Stat>
      <Stat name="Blocks a minute" hint="over the last 60 blocks">
        {read.blocks ? rates.blocks : coming}
      </Stat>
      <Stat
        name="Transactions a minute"
        hint={chain.lane ? "a line takes one" : "almost all of them run the model"}
      >
        {read.blocks ? rates.transactions : coming}
      </Stat>
      <LinesStat chain={chain} />
    </dl>
  );
}

function barLink({ slot, cls, height, title }: Bar) {
  const style: CSSProperties & { "--h": string } = { "--h": `${height}%` };
  const href = `#/block/${encodeURIComponent(slot)}`;
  return createElement("a", { key: slot, href, tabIndex: -1, className: cls, style, title });
}

function Stuck({ read }: { readonly read: LiveRead }) {
  const { actions } = useAround();
  const [retried, setRetried] = useState<LiveRead | null>(null);
  if (retried === read) return <Wait>Reading the last 60 blocks…</Wait>;
  const retry = () => {
    setRetried(read);
    actions.retry();
  };
  return (
    <span className="ex-stuck">
      The chain didn&apos;t answer.{" "}
      <button type="button" className="linklike" onClick={retry}>
        Try again
      </button>
    </span>
  );
}

export function Pulse({ chain, read, activity }: PulseProps) {
  const { drawnAt } = useAround();
  const { blocks, failed } = read;
  const newest = blocks?.[0]?.time;
  const age = newest ? ago(newest, drawnAt) : "";
  const onTheWay = failed ? <Stuck read={read} /> : <Wait>Reading the last 60 blocks…</Wait>;
  return (
    <>
      <Numbers chain={chain} read={read} activity={activity} />
      <Chart
        bars={blocks ? barsOf(activity, chain.lane).map(barLink) : !failed && SK_BARS}
        label={
          blocks
            ? `Transactions in each of the last ${blocks.length} blocks`
            : "The last 60 blocks, not here yet"
        }
        axis={blocks ? age : onTheWay}
        lane={chain.lane}
      />
    </>
  );
}
