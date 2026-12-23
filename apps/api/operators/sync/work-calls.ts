import { PublicKey } from "@solana/web3.js";
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";
import { pass, refuse } from "../../http/index.ts";

const KB = 1024;
const CALL_MAX = {
  take: 64 * KB,
  words: 4096 * KB,
  answers: 4096 * KB,
  checked: 4096 * KB,
  invite: 64 * KB,
  join: KB,
  requests: KB,
  link: 2 * KB,
  unblock: 64 * KB,
};
type Call = keyof typeof CALL_MAX;
export const CALLS = Object.keys(CALL_MAX) as Call[];

export const WORK = new RegExp(`^/sync/work/(${CALLS.join("|")})$`);

export function operatorKeys(text: string | undefined): string[] {
  const keys = new Set<string>();
  for (const word of String(text || "").split(/[\s,]+/).filter(Boolean)) {
    try {
      keys.add(new PublicKey(word).toBase58());
    } catch {
      throw new Error(`LANE_OPERATORS lists operators' keys, and ${JSON.stringify(word)} isn't a key`);
    }
  }
  return [...keys];
}

export type JoinLimit = { open: (address: string, now?: number) => boolean; count: (address: string, now?: number) => void };

export function joinLimit({ perAddress = 5, windowMs = 60 * 60 * 1000, most = 10_000 } = {}): JoinLimit {
  const seen = new Map<string, { since: number; count: number }>();
  const live = (address: string, now: number) => {
    const entry = seen.get(address);
    if (entry && now - entry.since >= windowMs) seen.delete(address);
    return seen.get(address);
  };
  return {
    open(address, now = Date.now()) {
      const entry = live(address, now);
      return !entry || entry.count < perAddress;
    },
    count(address, now = Date.now()) {
      const entry = live(address, now);
      if (entry) {
        entry.count += 1;
        return;
      }
      for (const [a, e] of seen) if (now - e.since >= windowMs) seen.delete(a);
      for (const oldest of seen.keys()) {
        if (seen.size < most) break;
        seen.delete(oldest);
      }
      seen.set(address, { since: now, count: 1 });
    },
  };
}

export function passWork(req: IncomingMessage, res: ServerResponse, nodeUrl: string, answered?: (status: number) => void): void {
  const url = (req.url ?? "").split("?")[0] ?? "";
  const call = WORK.exec(url)?.[1] as Call | undefined;
  if (!call || req.method !== "POST") return refuse(req, res, 404, "none", "There is no such call.");
  const max = CALL_MAX[call];
  const length = Number(req.headers["content-length"] ?? NaN);
  if (!(length >= 1 && length <= max)) return refuse(req, res, 413, "size", `A call is 1 to ${max} bytes, and says how long it is.`);
  const headers: OutgoingHttpHeaders = { "Content-Length": length };
  for (const name of ["x-neuron-key", "x-neuron-signature"]) if (req.headers[name]) headers[name] = req.headers[name];
  return pass(req, res, new URL(url, nodeUrl), headers, answered);
}
