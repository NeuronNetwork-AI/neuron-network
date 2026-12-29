import { shortAddress } from "../wallet/address.ts";
import { headline, rangeLine } from "./findings.ts";
import type { WalletReport } from "./report.ts";

type SummaryCardProps = {
  readonly report: WalletReport;
  readonly removed: ReadonlySet<string>;
};

export function SummaryCard({ report, removed }: SummaryCardProps) {
  const { isFound, words } = headline(report, removed);
  return (
    <div className={`card cu__card cu__summary ${isFound ? "is-found" : "is-clean"}`}>
      <p className="caption">
        Wallet <span className="cu__who">{shortAddress(report.address)}</span>
      </p>
      <h2 className="cu__h">{words}</h2>
      <p className="cu__sub">{rangeLine(report.history)}</p>
    </div>
  );
}
