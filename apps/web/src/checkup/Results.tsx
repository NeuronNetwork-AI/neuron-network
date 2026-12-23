import { useEffect, useRef } from "react";
import { NotAWallet, TokenAccount } from "./OtherAccount.tsx";
import type { Report } from "./report.ts";
import type { Shown } from "./useCheck.ts";
import { WalletFindings } from "./WalletFindings.tsx";

function scrolling(): ScrollBehavior {
  return matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function useBroughtToReader(id: number | undefined) {
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (id === undefined || !area.current) return;
    const heading = area.current.querySelector("h2");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    area.current.scrollIntoView({ behavior: scrolling(), block: "start" });
  }, [id]);
  return area;
}

type FindingProps = {
  readonly report: Report;
  readonly onCheck: (address: string) => void;
  readonly onAgain: () => void;
};

function Finding({ report, onCheck, onAgain }: FindingProps) {
  switch (report.kind) {
    case "token-account":
      return <TokenAccount wallet={report.wallet} onCheck={onCheck} />;
    case "not-a-wallet":
      return <NotAWallet what={report.what} />;
    case "wallet":
      return <WalletFindings report={report} onAgain={onAgain} />;
  }
}

type ResultsProps = Omit<FindingProps, "report"> & {
  readonly shown: Shown | null;
};

export function Results({ shown, onCheck, onAgain }: ResultsProps) {
  const area = useBroughtToReader(shown?.id);
  return (
    <div className="cu__results" ref={area} hidden={!shown}>
      {shown && (
        <Finding key={shown.id} report={shown.report} onCheck={onCheck} onAgain={onAgain} />
      )}
    </div>
  );
}
