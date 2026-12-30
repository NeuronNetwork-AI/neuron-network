import type { AttributedEvent } from "../decode/logEvents.ts";
import { sol } from "../format/numbers.ts";
import { AddressLink } from "../parts/links.tsx";
import { Folded } from "../parts/Section.tsx";
import { useAround } from "../parts/surroundings.ts";
import { Cell, Table } from "../parts/Table.tsx";
import { Args } from "../parts/Value.tsx";
import type { TransactionReport } from "../reads/transaction.ts";
import { shownArgs } from "../words/shownValue.ts";
import type { AccountRow } from "../words/transactionDetails.ts";
import { InstructionView } from "./Instruction.tsx";

function Events({ events }: { readonly events: readonly AttributedEvent[] }) {
  const { directory } = useAround();
  return (
    <Folded title="Neuron events" count={events.length}>
      {events.map((event, i) => (
        <div key={i} className="ix">
          <div className="ix__head">
            <strong>{event.name}</strong> <span className="pill pill--neuron">{event.program}</span>
          </div>
          <Args entries={shownArgs(event.fields, { directory })} />
        </div>
      ))}
    </Folded>
  );
}

function Change({ change }: { readonly change: number }) {
  if (!change) return <span className="muted">—</span>;
  return (
    <span className={change > 0 ? "pill pill--ok" : "pill pill--bad"}>
      {`${change > 0 ? "+" : "−"}${sol(Math.abs(change))}`}
    </span>
  );
}

function accountRow({ address, role, change }: AccountRow, i: number) {
  return (
    <tr key={i}>
      <Cell label="Account">
        <AddressLink address={address} />
      </Cell>
      <Cell label="Role">{role}</Cell>
      <Cell label="SOL change">
        <Change change={change} />
      </Cell>
    </tr>
  );
}

export function Folds({ report }: { readonly report: TransactionReport }) {
  const { events, top, accounts, transaction } = report;
  const { logs } = transaction.meta;
  return (
    <>
      {events.length > 0 && <Events events={events} />}
      <Folded title="Instructions" count={top.length}>
        {top.map(({ instruction, inner }, i) => (
          <InstructionView key={i} instruction={instruction} inner={inner} />
        ))}
      </Folded>
      <Folded title="Accounts" count={accounts.length}>
        <Table
          heads={["Account", "Role", "SOL change"]}
          rows={accounts.map(accountRow)}
          empty="No accounts."
        />
      </Folded>
      <Folded title="Program logs" count={logs.length}>
        <pre className="logs">{logs.join("\n")}</pre>
      </Folded>
    </>
  );
}
