import { plural, sol } from "../format/numbers.ts";
import { FieldList } from "../parts/FieldList.tsx";
import { AddressLink } from "../parts/links.tsx";
import { Panel, Section } from "../parts/Section.tsx";
import { Summary } from "../parts/Summary.tsx";
import { sectionIds, useAround } from "../parts/surroundings.ts";
import { Words } from "../parts/Words.tsx";
import { LANE } from "../programs/labels.ts";
import type { FoundAccount } from "../reads/accountReport.ts";
import type { TxRow } from "../session/txRows.ts";
import type { PhaseTable } from "../words/phaseStages.ts";
import { AccountDetails } from "./AccountDetails.tsx";
import { ContentsSection } from "./Contents.tsx";
import { AccountHistory } from "./History.tsx";
import { LatestWritten } from "./LatestWritten.tsx";
import { PostQuantum } from "./PostQuantum.tsx";

export type AccountPageProps = {
  readonly report: FoundAccount;
  readonly rows: readonly TxRow[];
  readonly phaseTable: PhaseTable | undefined;
  readonly onLive: boolean;
};

function What({ report }: { readonly report: FoundAccount }) {
  const { lamports, owner, data } = report.account;
  return (
    <Summary
      facts={[
        ["Balance", sol(lamports)],
        ["Owned by", <AddressLink key="owner" address={owner} />],
        ["Stores", plural(data.length, "byte")],
      ]}
    >
      <Words parts={report.sentence} />
    </Summary>
  );
}

function bodySections(report: FoundAccount, next: () => string) {
  const { contents, details, decimals, key, account } = report;
  const holds = account.owner === LANE ? "conversation" : "session";
  return (
    <>
      {contents && (
        <ContentsSection id={next()} title={`What this ${holds} holds`} contents={contents} />
      )}
      {details.length > 0 && (
        <Section id={next()} title="Details">
          <Panel>
            <FieldList fields={details} decimals={decimals} />
          </Panel>
        </Section>
      )}
      {key && <PostQuantum id={next()} record={key} />}
    </>
  );
}

export function AccountPage({ report, rows, phaseTable, onLive }: AccountPageProps) {
  const next = sectionIds(useAround().firstSection);
  const { address, account, latest, speaker, history, isRelated } = report;
  const each = isRelated ? ", and what each one did" : "";
  return (
    <>
      <What report={report} />
      {bodySections(report, next)}
      {latest && phaseTable && (
        <LatestWritten id={next()} latest={latest} speaker={speaker} table={phaseTable} />
      )}
      <AccountHistory
        id={next()}
        desc={`The newest transactions that used this account${each}.`}
        history={history}
        rows={rows}
        withWho={onLive && !speaker}
      />
      <AccountDetails address={address} account={account} />
    </>
  );
}
