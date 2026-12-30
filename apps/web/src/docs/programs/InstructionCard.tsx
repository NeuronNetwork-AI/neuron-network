import { Fragment } from "react";
import { CellCode } from "../frame/CellCode.tsx";
import { DocsTable } from "../frame/DocsTable.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { DocText } from "./DocText.tsx";
import type { Account, Field } from "./idl.ts";
import { InlineCode } from "./InlineCode.tsx";
import type { AnchoredInstruction } from "./programOutline.ts";

const ACCOUNTS_HEAD = tableRow("Account", "Flags", "Notes");

function flagsOf({ writable, signer, optional, hasFixedAddress }: Account): string[] {
  return [
    ...(writable ? ["writable"] : []),
    ...(signer ? ["signer"] : []),
    ...(optional ? ["optional"] : []),
    ...(hasFixedAddress ? ["fixed"] : []),
  ];
}

function accountRow(account: Account) {
  const isDerived = account.hasPda && !account.hasFixedAddress;
  return tableRow(
    <CellCode name={account.name} />,
    flagsOf(account).map((flag, index) => (
      <Fragment key={flag}>
        {index > 0 && " "}
        <span className="flag">{flag}</span>
      </Fragment>
    )),
    <>
      <DocText text={account.docs} Code={CellCode} />
      {account.docs && isDerived && " "}
      {isDerived && "PDA"}
    </>,
  );
}

function Arguments({ args }: { readonly args: readonly Field[] }) {
  return (
    <>
      <p className="ref__label">Arguments</p>
      <ul className="params">
        {args.map(({ name, type }) => (
          <li key={name}>
            <code>{name}</code> <span className="type">{type}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

type InstructionCardProps = {
  readonly instruction: AnchoredInstruction;
};

export function InstructionCard({ instruction }: InstructionCardProps) {
  const { id, name, docs, args, accounts } = instruction;
  return (
    <details className="ref">
      <summary>
        <h4 id={id}>{name}</h4>
      </summary>
      {docs && (
        <p>
          <DocText text={docs} Code={InlineCode} />
        </p>
      )}
      {args.length > 0 && <Arguments args={args} />}
      <p className="ref__label">Accounts</p>
      <DocsTable head={ACCOUNTS_HEAD} rows={accounts.map(accountRow)} />
    </details>
  );
}
