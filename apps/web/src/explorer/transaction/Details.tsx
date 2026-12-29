import { Fragment } from "react";
import { num, sol } from "../format/numbers.ts";
import { AddressLink, BlockLink } from "../parts/links.tsx";
import { Status } from "../parts/pills.tsx";
import { Panel, Section } from "../parts/Section.tsx";
import { FullTime } from "../parts/When.tsx";
import type { TransactionReport } from "../reads/transaction.ts";

type ReportProps = { readonly report: TransactionReport };

function Named({ name, hint }: { readonly name: string; readonly hint: string }) {
  return (
    <dt>
      {name}
      <span className="hint">{hint}</span>
    </dt>
  );
}

function Outcome({ report }: ReportProps) {
  const { slot, blockTime, meta } = report.transaction;
  return (
    <>
      <dt>Result</dt>
      <dd>
        <Status failure={meta.failure} />
        {meta.failure && (
          <>
            {" "}
            <span className="mono muted">{meta.failure}</span>
          </>
        )}
      </dd>
      <dt>Block</dt>
      <dd>
        <BlockLink slot={slot} />
      </dd>
      <dt>Time</dt>
      <dd>
        <FullTime unix={blockTime} />
      </dd>
      <dt>Fee</dt>
      <dd>{sol(meta.fee)}</dd>
      <Named name="Compute used" hint="how much work the network did for it" />
      <dd>{`${num(meta.computeUnits)} units`}</dd>
    </>
  );
}

function Signers({ report }: ReportProps) {
  const { signers, attested, keys } = report;
  return (
    <>
      <dt>Paid by</dt>
      <dd>
        <AddressLink address={keys.keys[0]} />
      </dd>
      <Named name="Signed by" hint="and the kind of signature each one made" />
      <dd>
        {signers.map((key, i) => (
          <Fragment key={key}>
            {i > 0 && <br />}
            <AddressLink address={key} />{" "}
            <span className="muted">
              {attested.has(key) ? `Ed25519 and ${attested.get(key)} (post-quantum)` : "Ed25519"}
            </span>
          </Fragment>
        ))}
      </dd>
    </>
  );
}

function Format({ report }: ReportProps) {
  const { version, message } = report.transaction;
  return (
    <>
      <dt>Format</dt>
      <dd>{version}</dd>
      {message.lookupTables.length > 0 && (
        <>
          <dt>Lookup tables</dt>
          <dd>
            {message.lookupTables.map((key, i) => (
              <Fragment key={key}>
                {i > 0 && ", "}
                <AddressLink address={key} />
              </Fragment>
            ))}
          </dd>
        </>
      )}
      {report.settings.map(({ label, text }) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>{text}</dd>
        </Fragment>
      ))}
    </>
  );
}

export function Details({ id, report }: ReportProps & { readonly id: string }) {
  return (
    <Section id={id} title="Details">
      <Panel>
        <dl className="kvs">
          <Outcome report={report} />
          <Signers report={report} />
          <Format report={report} />
          <Named
            name="Recent block hash"
            hint="ties it to a moment, so it can't be replayed later"
          />
          <dd className="mono">{report.transaction.message.recentBlockhash}</dd>
        </dl>
      </Panel>
    </Section>
  );
}
