import { useRef } from "react";
import { SiteFrame } from "../page/SiteFrame.tsx";
import { AboutCheckup } from "./AboutCheckup.tsx";
import { CheckForm } from "./CheckForm.tsx";
import { Results } from "./Results.tsx";
import { useCheck } from "./useCheck.ts";
import type { Status } from "./useCheck.ts";
import "./checkup.css";

function StatusLine({ status }: { readonly status: Status }) {
  const { text, kind } = status;
  return (
    <p
      className={kind === "quiet" ? "cu__status" : `cu__status is-${kind}`}
      role="status"
      aria-live="polite"
    >
      {text}
    </p>
  );
}

export function CheckupPage() {
  const input = useRef<HTMLInputElement>(null);
  const { status, isBusy, shown, check } = useCheck(input);
  const run = (typed: string) => void check(typed);
  const checkAddress = (address: string) => {
    if (input.current) input.current.value = address;
    run(address);
  };
  const again = () => {
    if (input.current) input.current.value = "";
    input.current?.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  return (
    <SiteFrame menuPage="checkup" section="Check-up">
      <main className="cu" id="main">
        <header className="cu__head">
          <p className="hud">Wallet check-up</p>
          <h1>Check your wallet</h1>
          <p className="lead">
            Paste a Solana address to see fake addresses made to look like ones it pays, and any
            permission that lets someone else move its tokens. You don&apos;t need to install
            anything or connect a wallet to look.
          </p>
        </header>
        <CheckForm input={input} isBusy={isBusy} check={run} checkAddress={checkAddress} />
        <StatusLine status={status} />
        <Results shown={shown} onCheck={checkAddress} onAgain={again} />
        <AboutCheckup />
      </main>
    </SiteFrame>
  );
}
