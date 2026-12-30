import { Fragment } from "react";
import type { Entry, Shown } from "../words/shownValue.ts";
import { AddressAnchor } from "./links.tsx";
import { When } from "./When.tsx";

function Muted({ children }: { readonly children: string }) {
  return <span className="muted">{children}</span>;
}

export function Value({ shown }: { readonly shown: Shown }) {
  switch (shown.kind) {
    case "text":
      return shown.text;
    case "dash":
      return "—";
    case "address":
      return <AddressAnchor address={shown.address} text={shown.text} />;
    case "empty":
      return <Muted>empty</Muted>;
    case "hex":
      return (
        <span className="mono" title={shown.full}>
          {shown.text}
        </span>
      );
    case "inUse":
      return <Muted>{shown.text}</Muted>;
    case "time":
      return <When unix={shown.unix} />;
    case "money":
      return (
        <>
          {shown.amount} <Muted>{`(${shown.raw})`}</Muted>
        </>
      );
    case "seconds":
      return (
        <>
          {shown.text}
          {shown.aside && (
            <>
              {" "}
              <Muted>{shown.aside}</Muted>
            </>
          )}
        </>
      );
    case "entries":
      return <Args entries={shown.entries} />;
  }
}

export function Pairs({ entries }: { readonly entries: readonly Entry[] }) {
  return entries.map(({ label, shown }, i) => (
    <Fragment key={i}>
      <dt>{label}</dt>
      <dd>
        <Value shown={shown} />
      </dd>
    </Fragment>
  ));
}

export function Args({ entries }: { readonly entries: readonly Entry[] }) {
  return (
    <dl className="args">
      <Pairs entries={entries} />
    </dl>
  );
}
