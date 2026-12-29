import { Heading, IdLine } from "../parts/Heading.tsx";
import { Summary } from "../parts/Summary.tsx";
import { sectionIds, useAround } from "../parts/surroundings.ts";
import { Words } from "../parts/Words.tsx";
import type { AddressReport } from "../reads/address.ts";
import { AccountPage } from "./AccountPage.tsx";
import type { AccountPageProps } from "./AccountPage.tsx";
import { PastTransactions } from "./History.tsx";
import { PostQuantum } from "./PostQuantum.tsx";

type Unheld = Exclude<AddressReport, { kind: "account" }>;

function Absent({ report }: { readonly report: Unheld }) {
  const next = sectionIds(useAround().firstSection);
  const { kind, sentence, key, history } = report;
  const isKey = kind === "keyOnly";
  return (
    <>
      <Summary isBad={!isKey}>
        <Words parts={sentence} />
      </Summary>
      {isKey && key && <PostQuantum id={next()} record={key} />}
      <PastTransactions
        id={next()}
        history={history}
        desc={
          isKey
            ? "The newest transactions this key signed."
            : "Transactions that used this address before it closed."
        }
      />
    </>
  );
}

type AddressProps = Omit<AccountPageProps, "report"> & { readonly report: AddressReport };

export function AddressPage({ report, ...rest }: AddressProps) {
  return (
    <>
      <Heading title={report.title} />
      <IdLine id={report.address} />
      {report.kind === "account" ? (
        <AccountPage report={report} {...rest} />
      ) : (
        <Absent report={report} />
      )}
    </>
  );
}
