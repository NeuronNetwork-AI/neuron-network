import { num } from "../format/numbers.ts";
import type { LiveChain } from "../live/liveChain.ts";
import type { Turn } from "../live/parseTurn.ts";
import { addressHref } from "../parts/links.tsx";
import { PHASE_HEADS, PhaseTableView } from "../parts/PhaseTableView.tsx";
import { Panel, Section } from "../parts/Section.tsx";
import { SkRows } from "../parts/waiting.tsx";
import type { PhaseTable } from "../words/phaseStages.ts";

type LatestLineProps = {
  readonly id: string;
  readonly chain: LiveChain;
  readonly turn: Turn;
  readonly table: PhaseTable | undefined;
};

function askedWords({ lane }: LiveChain, { n, name }: Turn): string {
  return lane
    ? `The question behind turn ${num(n)}, ${name}'s line, and the block the chain wrote its answer into.`
    : `Every transaction behind turn ${num(n)}, ${name}'s line, grouped by what it did.`;
}

export function LatestLine({ id, chain, turn, table }: LatestLineProps) {
  const target = chain.lane ? (chain.session ?? "") : chain.program;
  const more = (
    <a className="ex-section__more" href={addressHref(target)}>
      All transactions →
    </a>
  );
  return (
    <Section
      id={id}
      title="How the latest line was written"
      desc={askedWords(chain, turn)}
      more={more}
    >
      <Panel>
        {table ? <PhaseTableView table={table} /> : <SkRows heads={PHASE_HEADS} count={3} />}
      </Panel>
    </Section>
  );
}
