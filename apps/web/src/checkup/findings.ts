import type { History, WalletReport } from "./report.ts";
import { date, plural } from "./words.ts";

function openCount(report: WalletReport, removed: ReadonlySet<string>): number {
  return report.delegates.filter(({ account }) => !removed.has(account)).length;
}

function counted(count: number, one: string, many: string): string[] {
  return count ? [plural(count, one, many)] : [];
}

function partsOf(report: WalletReport, removed: ReadonlySet<string>): string[] {
  const { handedTo, losses, fakeCount, handovers } = report;
  return [
    ...(handedTo === null ? [] : ["the wallet was handed to a program"]),
    ...counted(losses.length, "payment to a fake", "payments to fakes"),
    ...counted(openCount(report, removed), "open permission", "open permissions"),
    ...counted(fakeCount, "fake address", "fake addresses"),
    ...counted(handovers.length, "token account handed over", "token accounts handed over"),
  ];
}

export type Headline = {
  readonly isFound: boolean;
  readonly words: string;
};

export function headline(report: WalletReport, removed: ReadonlySet<string>): Headline {
  const parts = partsOf(report, removed);
  if (!parts.length) return { isFound: false, words: "Nothing wrong found" };
  const words = parts
    .join(", ")
    .replace(/^./, (first) => first.toUpperCase())
    .replace(/, ([^,]*)$/, " and $1");
  return { isFound: true, words };
}

export function isClean(report: WalletReport): boolean {
  return !report.closers.length && !headline(report, new Set()).isFound;
}

export function rangeLine(history: History): string {
  if (history.kind === "none") return "This address has no transactions yet.";
  const { read, all, from, to } = history;
  const range = `${date(from)} to ${date(to)}.`;
  if (all) return `From all ${plural(read, "transaction", "transactions")}, ${range}`;
  return `From the last ${read.toLocaleString("en-US")} transactions, ${range}`;
}
