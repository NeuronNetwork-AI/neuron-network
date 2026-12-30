import { num, shortened } from "../format/numbers.ts";
import { BlockLink } from "../parts/links.tsx";
import { Panel, Section } from "../parts/Section.tsx";
import { Stat } from "../parts/Stat.tsx";
import { sectionIds, useAround } from "../parts/surroundings.ts";
import { Cell, Table } from "../parts/Table.tsx";
import { When } from "../parts/When.tsx";
import type { HomeReport, RecentBlock } from "../reads/home.ts";
import { NEWEST_BLOCKS, OTHER_LEAD } from "./leads.ts";
import { Health } from "./ModelStatus.tsx";

type NetworkReport = Extract<HomeReport, { kind: "network" }>;

const counted = (value: number | undefined) => (value === undefined ? "—" : num(value));

function Status({ report }: { readonly report: NetworkReport }) {
  const { slot, height, transactionCount, health, version, genesis } = report;
  return (
    <>
      <dl className="stats-grid">
        <Stat name="Latest block">{num(slot)}</Stat>
        <Stat name="Block height">{counted(height)}</Stat>
        <Stat name="Transactions so far">{counted(transactionCount)}</Stat>
        <Stat name="Network" hint={version === undefined ? "" : `version ${version}`} small>
          <Health health={health} />
        </Stat>
      </dl>
      {genesis !== undefined && (
        <p className="fine">
          Genesis hash <span className="mono">{genesis}</span>
        </p>
      )}
    </>
  );
}

function blockRow({ slot, block }: RecentBlock, isNew: boolean) {
  return (
    <tr key={slot} className={isNew ? " is-new" : ""}>
      <Cell label="Block">
        <BlockLink slot={slot} />
      </Cell>
      <Cell label="When">
        <When unix={block.blockTime} />
      </Cell>
      <Cell label="Transactions" cls="num">
        {block.signatures.length}
      </Cell>
      <Cell label="Block hash">
        <span className="mono" title={block.blockhash}>
          {shortened(block.blockhash, 8)}
        </span>
      </Cell>
    </tr>
  );
}

type BlocksProps = { blocks: NetworkReport["blocks"]; fresh: ReadonlySet<string> };

function Blocks({ blocks, fresh }: BlocksProps) {
  if (blocks === "unsupported") {
    return (
      <p className="empty">
        This network doesn&apos;t support <code>getBlocks</code>, so recent blocks can&apos;t be
        listed. Search for a transaction or address instead.
      </p>
    );
  }
  const heads = ["Block", "When", { text: "Transactions", cls: "num" } as const, "Block hash"];
  const rows = blocks.map((each) => blockRow(each, fresh.has(`block${each.slot}`)));
  return <Table heads={heads} rows={rows} empty="No blocks yet." />;
}

type NetworkHomeProps = BlocksProps & {
  readonly report: NetworkReport;
  readonly heading: string;
};

export function NetworkHome({ report, heading, blocks, fresh }: NetworkHomeProps) {
  const next = sectionIds(useAround().firstSection);
  return (
    <>
      <div className="ex-title">
        <h1>{heading}</h1>
      </div>
      <p className="ex-lead">{OTHER_LEAD}</p>
      <Section id={next()} title="Status" desc="The network right now.">
        <Status report={report} />
      </Section>
      <Section id={next()} title="Latest blocks" desc={NEWEST_BLOCKS}>
        <Panel>
          <Blocks blocks={blocks} fresh={fresh} />
        </Panel>
      </Section>
    </>
  );
}
