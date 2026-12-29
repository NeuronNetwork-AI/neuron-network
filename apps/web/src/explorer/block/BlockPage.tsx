import { num } from "../format/numbers.ts";
import { Heading } from "../parts/Heading.tsx";
import { Folded, Panel, Section } from "../parts/Section.tsx";
import { Summary } from "../parts/Summary.tsx";
import type { Fact } from "../parts/Summary.tsx";
import { sectionIds, useAround } from "../parts/surroundings.ts";
import { When } from "../parts/When.tsx";
import { Words } from "../parts/Words.tsx";
import type { BlockReport } from "../reads/block.ts";
import { answersOf } from "../rpc/parseBlock.ts";
import { Answers } from "./Answers.tsx";
import { BlockDetails } from "./BlockDetails.tsx";
import { foldBlockRows } from "./blockRows.ts";
import { RowTable } from "./RowTable.tsx";

function factsOf({ block, computeUnits, turn }: BlockReport): Fact[] {
  const hasLane = block.neuron !== "none" && block.neuron.laneRoot !== undefined;
  const facts: (Fact | false)[] = [
    ["When", <When key="when" unix={block.blockTime} />],
    ["Transactions", num(block.transactions.length)],
    hasLane && ["Answers", num(answersOf(block).length)],
    ["Compute used", num(computeUnits)],
    turn !== undefined && ["Part of", `turn ${num(turn.n)}, ${turn.name}'s line`],
  ];
  return facts.filter((fact) => fact !== false);
}

function Neighbours({ slot }: { readonly slot: number }) {
  return (
    <span className="ex-title__nav">
      {slot > 0 && <a href={`#/block/${slot - 1}`}>{`← ${num(slot - 1)}`}</a>}
      <a href={`#/block/${slot + 1}`}>{`${num(slot + 1)} →`}</a>
    </span>
  );
}

function Transactions({ id, report, onLive }: BlockProps & { readonly id: string }) {
  const { rows } = report;
  const groups = foldBlockRows(rows);
  const withWho = onLive && rows.some((row) => row.speaker);
  const desc =
    groups.length < rows.length
      ? "What this block's transactions did, in the order they ran. A run of the same thing is one row."
      : "Every transaction in this block, in the order they ran.";
  const each = rows.map((row) => ({ ...row, lastIndex: row.index, count: 1 }));
  return (
    <>
      <Section id={id} title="Transactions" desc={desc}>
        <Panel>
          <RowTable rows={groups} withWho={withWho} empty="No transactions in this block." />
        </Panel>
      </Section>
      {groups.length < rows.length && (
        <Folded title="Every transaction, one by one" count={rows.length}>
          <RowTable rows={each} withWho={withWho} empty="" />
        </Folded>
      )}
    </>
  );
}

type BlockProps = { readonly report: BlockReport; readonly onLive: boolean };

export function BlockPage({ report, onLive }: BlockProps) {
  const next = sectionIds(useAround().firstSection);
  const { slot, block, sentence } = report;
  const answers = answersOf(block);
  return (
    <>
      <Heading title={`Block ${num(slot)}`}>
        <Neighbours slot={slot} />
      </Heading>
      <Summary facts={factsOf(report)}>
        <Words parts={sentence} />
      </Summary>
      {answers.length > 0 && <Answers id={next()} answers={answers} />}
      <Transactions id={next()} report={report} onLive={onLive} />
      <BlockDetails block={block} />
    </>
  );
}
