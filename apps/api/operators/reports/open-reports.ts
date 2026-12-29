import { dayOf } from "./days.ts";
import { KeptReports } from "./kept-reports.ts";
import type { OperatorsInfo, PendingChecker, ShownOperator } from "./listing.ts";
import { forgetOldLog, moveOldLog } from "./old-log.ts";
import { ourChain } from "./our-chain.ts";
import { OperatorError } from "./refusals.ts";
import { pathsBeside } from "./report-files.ts";
import { checkReport } from "./taking.ts";
import type { Checked, SignedReport } from "./taking.ts";

export type LogInfo = { bytes: number; head: string | null };
export type ReportsSources = { file: string; maxBytes: number; oddAfter: number; chain: string; nodeUrl: () => string; now?: () => number };
export type TakenReport = { ok: true; id: string; agrees: boolean | null } & OperatorsInfo;
export type OpenReports = {
  file: () => string;
  take: (body: SignedReport, client: string) => Promise<TakenReport>;
  list: () => ShownOperator[];
  pending: () => PendingChecker[];
  info: () => OperatorsInfo & { record: LogInfo };
  reset: (chain: string) => void;
};

async function checkedOrDown(checking: Promise<Checked>): Promise<Checked> {
  try {
    return await checking;
  } catch (e) {
    throw e instanceof OperatorError ? e : new OperatorError("down");
  }
}

export async function openReports({ file, maxBytes, oddAfter, chain, nodeUrl, now = Date.now }: ReportsSources): Promise<OpenReports> {
  const paths = pathsBeside(file);
  let on = { chain, ours: ourChain(nodeUrl) };
  await moveOldLog({ from: file, to: paths.published, chain, today: dayOf(now()), dayEnds: on.ours.dayEnds });
  forgetOldLog(file, now());
  const kept = new KeptReports(paths, { chain, oddAfter, maxBytes, now });
  return {
    file: () => kept.publicFile(),
    take: async (body, client) => {
      kept.refuseWhenFull();
      const { id, agrees, entry } = await checkedOrDown(checkReport(body, { ...on, now: now() }));
      if (entry) kept.add(entry, client);
      return { ok: true, id, agrees, ...kept.info() };
    },
    list: () => kept.list(),
    pending: () => kept.pending(),
    info: () => ({ ...kept.info(), record: kept.record() }),
    reset: (next) => {
      on = { chain: next, ours: ourChain(nodeUrl) };
      kept.reset(next);
    },
  };
}
