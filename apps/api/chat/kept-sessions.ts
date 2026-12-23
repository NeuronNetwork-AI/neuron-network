import fs from "node:fs";
import { z } from "zod";
import { isAddress } from "./address.ts";

const Kept = z.object({
  genesis: z.string(),
  maxSeq: z.number(),
  owner: z.string().nullish(),
  sessions: z.array(z.tuple([z.number(), z.string().refine(isAddress)])),
});

type KeptSessions = { genesis: string; maxSeq: number; owner: string; sessions: [number, string][] };

export function readKept(file: string, ownerBefore: string): KeptSessions | null {
  if (!fs.existsSync(file)) return null;
  try {
    const kept = Kept.parse(JSON.parse(fs.readFileSync(file, "utf8")));
    return { ...kept, owner: kept.owner ?? ownerBefore };
  } catch {
    return null;
  }
}

export function keep(file: string, sessions: KeptSessions): void {
  const next = `${file}.tmp`;
  fs.writeFileSync(next, JSON.stringify(sessions));
  fs.renameSync(next, file);
}

export function readerSessionsFile(file: string | null, id: string, index: number): string | null {
  if (!file || index === 0) return file;
  return file.replace(/(\.json)?$/, `-${id}$1`);
}
