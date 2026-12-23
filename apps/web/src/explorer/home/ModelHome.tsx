import { LLM_DEVNET } from "../programs/labels.ts";
import { Panel, Section } from "../parts/Section.tsx";
import { sectionIds, useAround } from "../parts/surroundings.ts";
import { TxTable } from "../parts/TxTables.tsx";
import type { TxRow } from "../session/txRows.ts";
import { DEVNET_LEAD, LATEST_HERE, ON_THIS_NETWORK_LEAD, WHATS_HERE } from "./leads.ts";
import { ModelCards } from "./ModelCards.tsx";
import { ModelStatus } from "./ModelStatus.tsx";
import type { ModelHomeReport } from "./ModelStatus.tsx";
import { Opening } from "./Opening.tsx";

type ModelHomeProps = {
  readonly report: ModelHomeReport;
  readonly rows: readonly TxRow[];
  readonly fresh: ReadonlySet<string>;
};

export function ModelHome({ report, rows, fresh }: ModelHomeProps) {
  const { onDevnet, firstSection } = useAround();
  const next = sectionIds(firstSection);
  const { opening } = report;
  const all = (
    <a className="ex-section__more" href={`#/address/${LLM_DEVNET}`}>
      All transactions →
    </a>
  );
  return (
    <>
      <div className="ex-title">
        <h1>{`The language model on ${onDevnet ? "Solana devnet" : "this network"}`}</h1>
      </div>
      <p className="ex-lead">{onDevnet ? DEVNET_LEAD : ON_THIS_NETWORK_LEAD}</p>
      <Section
        id={next()}
        title="Status"
        desc="The network right now, and when the model's program last did something on it."
      >
        <ModelStatus report={report} />
      </Section>
      <Section id={next()} title="What's here" desc={WHATS_HERE}>
        <ModelCards report={report} />
        {opening?.text ? <Opening opening={opening} /> : null}
      </Section>
      <Section id={next()} title="Latest language model transactions" desc={LATEST_HERE} more={all}>
        <Panel>
          <TxTable rows={rows} fresh={fresh} />
        </Panel>
      </Section>
    </>
  );
}
