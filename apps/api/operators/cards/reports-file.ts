import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { isMissing } from "../lending/node-files.ts";

export const REPORTS_FILE = "lane-card-reports.json";

const Kind = z.object({ system: z.string(), cards: z.array(z.object({ name: z.string(), driver: z.string() })).min(1) });
const Check = z.object({ model: z.string(), cards: Kind.shape.cards, found: z.string() });
const Machine = z.object({ system: z.string(), checks: z.array(Check) });
const Kept = z.object({ machines: z.record(z.string(), z.unknown()), refused: z.array(Kind) });

export type Kind = z.infer<typeof Kind>;
export type Machine = z.infer<typeof Machine>;
export type Reports = { machines: Machine[]; refused: Kind[] };

export function readReports(dataDir: string): Reports {
  const { machines, refused } = Kept.parse(JSON.parse(fs.readFileSync(path.join(dataDir, REPORTS_FILE), "utf8")));
  const readable = Object.values(machines).flatMap((machine) => Machine.safeParse(machine).data ?? []);
  return { machines: readable, refused };
}

export function versionOf(dataDir: string): string | null {
  try {
    const { mtimeMs, size, ino } = fs.statSync(path.join(dataDir, REPORTS_FILE));
    return `${ino} ${mtimeMs} ${size}`;
  } catch (e) {
    if (isMissing(e)) return null;
    throw e;
  }
}
