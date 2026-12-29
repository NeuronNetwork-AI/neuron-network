import { sol } from "../format/numbers.ts";
import { Heading, IdLine } from "../parts/Heading.tsx";
import { BlockLink } from "../parts/links.tsx";
import { Status } from "../parts/pills.tsx";
import { Summary } from "../parts/Summary.tsx";
import { sectionIds, useAround } from "../parts/surroundings.ts";
import { When } from "../parts/When.tsx";
import { Words } from "../parts/Words.tsx";
import type { TransactionReport } from "../reads/transaction.ts";
import { Details } from "./Details.tsx";
import { Folds } from "./Folds.tsx";
import { TheAnswer, wordsSection } from "./WordsSent.tsx";
import { Written } from "./Written.tsx";

export function TransactionPage({ report }: { readonly report: TransactionReport }) {
  const next = sectionIds(useAround().firstSection);
  const { transaction, signature, sentence, instruction, said, answer } = report;
  const { slot, blockTime, meta } = transaction;
  return (
    <>
      <Heading title="Transaction" />
      <IdLine id={signature} />
      <Summary
        isBad={meta.failure !== undefined}
        facts={[
          ["Result", <Status key="result" failure={meta.failure} />],
          ["When", <When key="when" unix={blockTime} />],
          ["Block", <BlockLink key="block" slot={slot} />],
          ["Fee", sol(meta.fee)],
        ]}
      >
        <Words parts={sentence} />
      </Summary>
      {wordsSection(report)?.(next())}
      {answer && <TheAnswer id={next()} found={answer} />}
      {said && instruction?.name === "Step" && <Written id={next()} said={said} />}
      <Details id={next()} report={report} />
      <Folds report={report} />
    </>
  );
}
