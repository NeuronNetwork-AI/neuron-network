import { labelFor } from "../network/endpoint.ts";
import { readHome } from "../reads/home.ts";
import type { HomeReport } from "../reads/home.ts";
import type { StillWanted } from "../rpc/generation.ts";
import { readingOf } from "./explorer.ts";
import type { Explorer } from "./explorer.ts";
import { publish } from "./publish.ts";
import { txRows } from "./txRows.ts";
import { pause } from "./world.ts";

function shownKeys(report: HomeReport, rows: ReturnType<typeof txRows>): string[] {
  if (report.kind === "model") return rows.map((row) => row.entry.signature);
  return report.blocks === "unsupported" ? [] : report.blocks.map(({ slot }) => `block${slot}`);
}

export async function viewHome(explorer: Explorer, check: StillWanted): Promise<boolean> {
  const reading = readingOf(explorer, check);
  const report = await readHome(reading, pause);
  const rows =
    report.kind === "model" ? txRows(reading, report.signatures, report.summaries, 10) : [];
  const fresh = explorer.fresh(`home:${reading.endpoint}`, shownKeys(report, rows));
  const heading = labelFor(reading.endpoint, reading.liveEndpoint);
  const screen = { kind: "home" as const, heading, report, rows, fresh };
  publish(explorer, screen, report.kind === "model" ? 3 : 2);
  return true;
}
