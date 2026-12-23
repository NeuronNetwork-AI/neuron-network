import { Panel, Section } from "../parts/Section.tsx";
import { SimpleTxTable, TxTable } from "../parts/TxTables.tsx";
import type { History } from "../reads/accountReport.ts";
import type { TxRow } from "../session/txRows.ts";

type HistoryProps = {
  readonly history: History;
  readonly rows: readonly TxRow[];
  readonly withWho: boolean;
};

function Body({ history, rows, withWho }: HistoryProps) {
  if (history.kind === "failed") {
    return (
      <p className="empty">
        {history.message ?? (
          <>
            This network doesn&apos;t support <code>getSignaturesForAddress</code>.
          </>
        )}
      </p>
    );
  }
  if (history.kind === "summaries") return <TxTable rows={rows} withWho={withWho} withBlock />;
  return <SimpleTxTable entries={history.entries} />;
}

export function AccountHistory({ id, desc, ...body }: HistoryProps & { id: string; desc: string }) {
  return (
    <Section id={id} title="Transactions" desc={desc}>
      <Panel>
        <Body {...body} />
      </Panel>
    </Section>
  );
}

export function PastTransactions({ id, desc, history }: PastProps) {
  if (history.kind !== "signatures" || history.entries.length === 0) return null;
  return (
    <Section id={id} title="Transactions" desc={desc}>
      <Panel>
        <SimpleTxTable entries={history.entries} />
      </Panel>
    </Section>
  );
}

type PastProps = { readonly id: string; readonly desc: string; readonly history: History };
