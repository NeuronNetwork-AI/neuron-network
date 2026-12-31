import { DayEnds } from "./day-ends.ts";
import { dayOf } from "./days.ts";
import { KeptReports } from "./kept-reports.ts";
import type { OperatorsInfo, PendingChecker, ShownOperator } from "./listing.ts";
import { moveOldLog, oldLogForgetter } from "./old-log.ts";
import { ourBlocks } from "./our-blocks.ts";
import { OperatorError } from "./refusals.ts";
import { pathsBeside } from "./report-files.ts";
import { checkReport } from "./taking.ts";
import type { Checked, OurChain, SignedReport } from "./taking.ts";

const NOTE_DAY_END_EVERY_MS = 5 * 60_000;

export type LogInfo = { bytes: number; head: string | null };
export type ReportsSources = { file: string; maxBytes: number; oddAfter: number; chain: string; nodeUrl: () => string; now?: () => number; log: (line: string) => void };
export type TakenReport = { ok: true; id: string; agrees: boolean | null } & OperatorsInfo;
export type OpenReports = {
  file: () => string;
  take: (body: SignedReport, client: string) => Promise<TakenReport>;
  list: () => ShownOperator[];
  pending: () => PendingChecker[];
  info: () => OperatorsInfo & { record: LogInfo };
  reset: (chain: string) => void;
  noteDayEnd: () => Promise<void>;
};

async function checkedOrDown(checking: Promise<Checked>): Promise<Checked> {
  try {
    return await checking;
  } catch (e) {
    throw e instanceof OperatorError ? e : new OperatorError("down");
  }
}

export async function openReports({ file, maxBytes, oddAfter, chain, nodeUrl, now = Date.now, log }: ReportsSources): Promise<OpenReports> {
  const paths = pathsBeside(file);
  const chainAt = (on: string): { chain: string; ours: OurChain & { dayEnds: DayEnds } } => {
    const blocks = ourBlocks(nodeUrl);
    return { chain: on, ours: { blocks, dayEnds: new DayEnds({ file: paths.dayEnds, chain: on, blocks }) } };
  };
  let on = chainAt(chain);
  moveOldLog({ from: file, to: paths, chain, today: dayOf(now()) });
  const kept = new KeptReports(paths, { chain, oddAfter, maxBytes, now, log });
  const forgetOldLogOnceADay = oldLogForgetter({ file, now, log });
  const noteDayEnd = async (): Promise<void> => {
    forgetOldLogOnceADay();
    await on.ours.dayEnds.note(dayOf(now())).catch(() => undefined);
  };
  await noteDayEnd();
  setInterval(() => void noteDayEnd(), NOTE_DAY_END_EVERY_MS).unref();
  return {
    file: () => kept.publicFile(),
    take: async (body, client) => {
      kept.refuseWhenFull();
      await noteDayEnd();
      const { id, agrees, entry } = await checkedOrDown(checkReport(body, { ...on, now: now() }));
      if (entry) kept.add(entry, client);
      return { ok: true, id, agrees, ...kept.info() };
    },
    list: () => kept.list(),
    pending: () => kept.pending(),
    info: () => ({ ...kept.info(), record: kept.record() }),
    reset: (next) => {
      on = chainAt(next);
      kept.reset(next);
    },
    noteDayEnd,
  };
}
