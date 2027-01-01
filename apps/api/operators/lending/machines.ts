import { readInvited, readLinks, readRequests } from "./node-files.ts";
import type { Link } from "./node-files.ts";
import { isOut } from "./writers.ts";

const TRIAL_ANSWERS = 100;
const BLOCK_AFTER = 3;
export const STATUSES = ["waiting for its card check", "waiting for the gate", "not checked yet", "trial", "working", "paused by the gate", "out", "removed", "blocked", "checking the chain"] as const;

export type JoinStatus = "invited" | "waiting" | "unknown";
export type MachineStatus = (typeof STATUSES)[number];
export type Machine = { key: string; status: MachineStatus; written: number; wrong: number };
export type JoiningMachine = { key: string; job: "writes"; since: string | null; step: "linked" | "asked" };
export type Seen = { written?: number; wrong: number };
type JoiningAsked = { dataDir: string; first: string[]; now?: number; log?: (line: string) => void };

export function joining({ dataDir, first, now = Date.now() / 1000, log, checkers = new Set() }: JoiningAsked & { checkers?: ReadonlySet<string> }): JoiningMachine[] {
  const listed = new Set(readInvited(dataDir, first, log));
  const asked = readRequests(dataDir, now, log);
  const onlyChecks = (key: string): boolean => checkers.has(key) && !asked.includes(key);
  const rows = new Map<string, JoiningMachine>();
  for (const [key, link] of readLinks(dataDir)) {
    if (!link.letIn && !listed.has(key) && !onlyChecks(key)) rows.set(key, { key, job: "writes", since: new Date(link.at * 1000).toISOString(), step: "linked" });
  }
  for (const key of asked) {
    if (!listed.has(key) && !rows.has(key)) rows.set(key, { key, job: "writes", since: null, step: "asked" });
  }
  return [...rows.values()];
}

export function joinStatus({ dataDir, first, key, now = Date.now() / 1000, log }: JoiningAsked & { key: string }): JoinStatus {
  if (readInvited(dataDir, first, log).includes(key)) return "invited";
  return readRequests(dataDir, now, log).includes(key) ? "waiting" : "unknown";
}

type MachineFacts = { link: Pick<Link, "letIn">; invited: boolean; requested: boolean; standing: Seen; chances: number; passes: boolean | undefined; blocked: boolean; onlyChecks: boolean };

function machineStatus({ link, invited, requested, standing, chances, passes, blocked, onlyChecks }: MachineFacts): MachineStatus {
  if (isOut(standing.wrong, chances)) return "out";
  if (blocked) return "blocked";
  if (onlyChecks) return "checking the chain";
  if (link.letIn && !invited) return "removed";
  if (!invited) return requested ? "waiting for the gate" : "waiting for its card check";
  if (passes === undefined) return "not checked yet";
  if (!passes) return "paused by the gate";
  return (standing.written ?? 0) >= TRIAL_ANSWERS ? "working" : "trial";
}

type WalletFacts = { links: Map<string, Pick<Link, "wallet" | "letIn">>; invited: string[]; requests: string[]; standing: Record<string, Seen>; chances: number; passes: boolean | undefined; wallet: string; checkers?: ReadonlySet<string> };

export function machineRows({ links, invited, requests, standing, chances, passes, wallet, checkers = new Set() }: WalletFacts): Machine[] {
  const mine = [...links].filter(([, link]) => link.wallet === wallet);
  const out = mine.filter(([key]) => isOut(standing[key]?.wrong ?? 0, chances)).length;
  return mine.map(([key, link]) => {
    const seen = standing[key] || { written: 0, wrong: 0 };
    const onlyChecks = checkers.has(key) && !requests.includes(key) && standing[key] === undefined;
    const status = machineStatus({ link, invited: invited.includes(key), requested: requests.includes(key), standing: seen, chances, passes, blocked: out >= BLOCK_AFTER, onlyChecks });
    return { key, status, written: seen.written || 0, wrong: seen.wrong || 0 };
  });
}
