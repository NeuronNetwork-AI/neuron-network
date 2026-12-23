import { copyLog } from "../append-log/index.ts";
import { option } from "./options.ts";

const SERVER = option("url", "https://neuronnetwork.dev").replace(/\/$/, "");
const INFO_MS = 15_000;

type LogEnd = { bytes: number; head: string | null };
type Checked = LogEnd & { problems: string[] };
type ChainInfo = { record?: LogEnd | null; picks?: { record?: LogEnd } | null; guests?: { record?: LogEnd } | null };
type Copy = { route: string; header: string; out: string; log: "log" | "record"; of: string };

export async function bringUpToDate({ route, header, out, log, of }: Copy): Promise<boolean> {
  const { before, have, shorter, none } = await copyLog({ base: SERVER, route, header, out });
  if (none) {
    console.error(`the server has no ${log} of ${of} yet`);
    return false;
  }
  if (shorter) console.error(`the server's ${log} is shorter than the copy (${shorter} The copy has ${have} bytes). Nothing was fetched: ${out} is now the only record of the rest.`);
  console.log(`${out}: ${have - before} new bytes, ${have} in all`);
  return true;
}

async function recordOnServer(logIn: (info: ChainInfo) => LogEnd | null | undefined): Promise<LogEnd | null> {
  try {
    const answer = await fetch(`${SERVER}/rpc/info`, { signal: AbortSignal.timeout(INFO_MS) });
    return logIn((await answer.json()) as ChainInfo) ?? null;
  } catch {
    return null;
  }
}

export async function checkedWithServer<Copied extends Checked>(copy: Copied, logIn: (info: ChainInfo) => LogEnd | null | undefined): Promise<Copied & { fingerprint: string }> {
  const live = await recordOnServer(logIn);
  const isSameLength = live?.bytes === copy.bytes;
  if (isSameLength && live.head !== copy.head) copy.problems.push(`the server's fingerprint is ${live.head}, the copy's is ${copy.head}`);
  return { ...copy, fingerprint: `fingerprint ${copy.head}${isSameLength && live.head === copy.head ? ", the same as the server's" : ""}` };
}

export function tellProblems(problems: readonly string[]): void {
  for (const problem of problems) console.error(`  ${problem}`);
  if (problems.length) process.exit(1);
}

export function stopWith(error: unknown): void {
  console.error((error as Error).message || error);
  process.exit(1);
}
