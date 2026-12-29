import { num } from "../format/numbers.ts";
import { PhaseTableView } from "../parts/PhaseTableView.tsx";
import { Panel, Section } from "../parts/Section.tsx";
import type { LatestLine } from "../reads/latestLine.ts";
import type { PhaseTable } from "../words/phaseStages.ts";

type LatestProps = {
  readonly id: string;
  readonly latest: LatestLine;
  readonly speaker: string | undefined;
  readonly table: PhaseTable;
};

function behind({ turn, phases }: LatestLine, speaker: string | undefined): string {
  const { n, name } = turn;
  if (phases.kind === "lane") {
    return `The question behind turn ${num(n)}, ${name}'s line, and the block the chain wrote its answer into.`;
  }
  const whose = speaker ? "" : `, ${name}'s line`;
  return `Every transaction behind turn ${num(n)}${whose}, grouped by what it did.`;
}

export function LatestWritten({ id, latest, speaker, table }: LatestProps) {
  const whose = speaker ? `${speaker}'s` : "the";
  return (
    <Section id={id} title={`How ${whose} latest line was written`} desc={behind(latest, speaker)}>
      <Panel>
        <PhaseTableView table={table} />
      </Panel>
    </Section>
  );
}
