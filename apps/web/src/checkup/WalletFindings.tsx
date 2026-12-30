import { useState } from "react";
import { ApprovalsCard } from "./ApprovalsCard.tsx";
import { CleanCard } from "./CleanCard.tsx";
import { ClosersCard } from "./ClosersCard.tsx";
import { EndRow } from "./EndRow.tsx";
import { FakesCard } from "./FakesCard.tsx";
import { isClean } from "./findings.ts";
import { HandedWalletCard } from "./HandedWalletCard.tsx";
import { HandoversCard } from "./HandoversCard.tsx";
import { LossCard } from "./LossCard.tsx";
import type { Removal } from "./removeApprovals.ts";
import type { WalletReport } from "./report.ts";
import { SummaryCard } from "./SummaryCard.tsx";
import type { Told } from "./told.ts";

type Removals = {
  readonly round: number;
  readonly removed: ReadonlySet<string>;
  readonly told: Told | null;
};

const NONE_REMOVED: Removals = { round: 0, removed: new Set(), told: null };

function useRemovals() {
  const [removals, setRemovals] = useState(NONE_REMOVED);
  const add = ({ gone, told }: Removal) =>
    setRemovals(({ round, removed }) => ({
      round: round + 1,
      removed: new Set([...removed, ...gone]),
      told,
    }));
  return [removals, add] as const;
}

type WalletFindingsProps = {
  readonly report: WalletReport;
  readonly onAgain: () => void;
};

export function WalletFindings({ report, onAgain }: WalletFindingsProps) {
  const [{ round, removed, told }, add] = useRemovals();
  return (
    <>
      <SummaryCard key={`summary ${round}`} report={report} removed={removed} />
      {report.handedTo !== null && <HandedWalletCard owner={report.handedTo} />}
      {report.losses.map((loss, index) => (
        <LossCard key={`${index} ${loss.sig}`} loss={loss} tokens={report.tokens} />
      ))}
      {report.delegates.length > 0 && (
        <ApprovalsCard
          key={`approvals ${round}`}
          report={report}
          removed={removed}
          firstTold={told}
          onRemoved={add}
        />
      )}
      {report.closers.length > 0 && <ClosersCard report={report} />}
      {report.fakes.length > 0 && <FakesCard report={report} />}
      {report.handovers.length > 0 && <HandoversCard report={report} />}
      {isClean(report) && <CleanCard strangers={report.strangers} />}
      <EndRow fakeCount={report.fakeCount} onAgain={onAgain} />
    </>
  );
}
