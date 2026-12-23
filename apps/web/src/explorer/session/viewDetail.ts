import { readAddress } from "../reads/address.ts";
import type { AddressReport } from "../reads/address.ts";
import { readBlock } from "../reads/block.ts";
import { readTransaction } from "../reads/transaction.ts";
import { isLive } from "../reading.ts";
import type { Reading } from "../reading.ts";
import type { StillWanted } from "../rpc/generation.ts";
import { phaseTableOf } from "./drawLive.ts";
import { readingOf } from "./explorer.ts";
import type { Explorer } from "./explorer.ts";
import { publish } from "./publish.ts";
import type { Route } from "./route.ts";
import { txRows } from "./txRows.ts";
import { pause } from "./world.ts";

const MOST_ROWS = 25;

function addressScreen(reading: Reading, report: AddressReport) {
  const { history } = report;
  const rows =
    history.kind === "summaries"
      ? txRows(reading, history.entries, history.summaries, MOST_ROWS)
      : [];
  const latest = report.kind === "account" ? report.latest : null;
  const phaseTable = latest ? phaseTableOf(reading, latest.phases) : undefined;
  const onLive = isLive(reading);
  return { kind: "address" as const, report, onLive, rows, phaseTable };
}

async function detailScreen(
  explorer: Explorer,
  reading: Reading,
  { name, arg }: Exclude<Route, { name: "home" }>,
) {
  if (name === "block") {
    const report = await readBlock(reading, arg);
    return { kind: "block" as const, report, onLive: isLive(reading) };
  }
  if (name === "tx") {
    return { kind: "transaction" as const, report: await readTransaction(reading, arg) };
  }
  const effects = { sha256: explorer.world.sha256, pause };
  return addressScreen(reading, await readAddress(reading, arg, effects));
}

export async function viewDetail(
  explorer: Explorer,
  route: Exclude<Route, { name: "home" }>,
  check: StillWanted,
): Promise<boolean> {
  const screen = await detailScreen(explorer, readingOf(explorer, check), route);
  check();
  publish(explorer, screen);
  return true;
}
