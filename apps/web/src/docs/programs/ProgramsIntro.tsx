import { Fragment } from "react";
import type { WhereTheyRun } from "./whereTheyRun.ts";

function separatorBefore(index: number, total: number): string {
  if (index === 0) return "";
  return index === total - 1 ? " and " : ", ";
}

function Named({ titles }: { readonly titles: readonly string[] }) {
  return titles.map((title, index) => (
    <Fragment key={title}>
      {separatorBefore(index, titles.length)}
      <code>{title}</code>
    </Fragment>
  ));
}

function OnDevnet({ titles }: { readonly titles: readonly string[] }) {
  if (titles.length === 0) return null;
  const verb = titles.length > 1 ? "are" : "is";
  return (
    <>
      {" "}
      <Named titles={titles} /> {verb} on Solana&apos;s test network (devnet) at the address shown.
    </>
  );
}

function NotDeployed({ titles }: { readonly titles: readonly string[] }) {
  if (titles.length === 0) return null;
  const [verb, holder] = titles.length > 1 ? ["aren't", "they have"] : ["isn't", "it has"];
  return (
    <>
      {" "}
      <Named titles={titles} /> {verb} deployed anywhere, and the address shown is the one {holder}{" "}
      on a local validator.
    </>
  );
}

export function ProgramsIntro({ where }: { readonly where: WhereTheyRun }) {
  return (
    <>
      <p className="eyebrow">Build</p>
      <h1>Programs reference</h1>
      <p className="lead">
        Every instruction, account, event and error in the {where.count} Solana programs, generated
        from their Anchor IDLs.
        <OnDevnet titles={where.onDevnet} />
        <NotDeployed titles={where.notDeployed} /> None of these is on mainnet. The language
        model&apos;s program, which isn&apos;t an Anchor program, has been on mainnet since
        2026-12-15 (<a href="/docs/llm.html#mainnet">The language model</a>).
      </p>
      <div className="callout">
        <strong>Signers.</strong> Instructions marked <span className="flag">signer</span> need that
        key&apos;s signature. The fee payer can be anyone (a relayer), which is how assistant
        session keys never need SOL. In <code>neuron_allowance</code>, Anchor clients fill in{" "}
        <code>event_authority</code> and <code>program</code> automatically.
      </div>
    </>
  );
}
