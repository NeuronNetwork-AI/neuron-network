import { num } from "../format/numbers.ts";
import type { LiveChain } from "../live/liveChain.ts";
import { BlockLink } from "../parts/links.tsx";
import { Cell, Table } from "../parts/Table.tsx";
import type { Head } from "../parts/Table.tsx";
import { SkRows } from "../parts/waiting.tsx";
import { When } from "../parts/When.tsx";
import { Words } from "../parts/Words.tsx";
import type { LiveRead } from "../session/liveRead.ts";
import type { Activity, Spotted } from "./blocks.ts";
import { blockWork } from "./lineWords.ts";
import type { BlockWork } from "./lineWords.ts";

export const BLOCK_HEADS: readonly Head[] = [
  "Block",
  "When",
  { text: "Transactions", cls: "num" },
  "What it worked on",
];

function Work({ work }: { readonly work: BlockWork }) {
  if (work.kind === "words") return <Words parts={work.parts} />;
  return (
    <>
      <span className="pill pill--now">Now</span> {work.words}
    </>
  );
}

type Drawing = {
  readonly chain: LiveChain;
  readonly activity: Activity;
  readonly fresh: ReadonlySet<string>;
};

function blockRow(spot: Spotted, { chain, activity, fresh }: Drawing) {
  const { slot, time, transactions } = spot.block;
  return (
    <tr key={slot} className={fresh.has(`block${slot}`) ? " is-new" : ""}>
      <Cell label="Block">
        <BlockLink slot={slot} />
      </Cell>
      <Cell label="When">
        <When unix={time} />
      </Cell>
      <Cell label="Transactions" cls="num">
        {num(transactions)}
      </Cell>
      <Cell label="What it worked on" cls="wide">
        <Work work={blockWork(spot, chain.lane, activity.writer?.name)} />
      </Cell>
    </tr>
  );
}

export function BlockTable({ read, ...drawing }: Drawing & { readonly read: LiveRead }) {
  if (!read.blocks && !read.failed) return <SkRows heads={BLOCK_HEADS} count={8} />;
  const rows = drawing.activity.blocks
    .slice(-8)
    .toReversed()
    .map((spot) => blockRow(spot, drawing));
  const empty = read.blocks ? "No blocks yet." : "The newest blocks didn't arrive.";
  return <Table heads={BLOCK_HEADS} rows={rows} empty={empty} />;
}
