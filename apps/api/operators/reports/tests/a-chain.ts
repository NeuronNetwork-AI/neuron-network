import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { TestContext } from "node:test";
import { ed25519 } from "@noble/curves/ed25519";
import { Keypair } from "@solana/web3.js";
import { dataDirWith } from "../../tests/fixtures/served.ts";
import { openReports } from "../open-reports.ts";
import type { OpenReports, TakenReport } from "../open-reports.ts";

export const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
export const HEADING = "Neuron Network: an operator's report";
export const CALLER = "9.9.9.9";
const BEGAN = Date.parse("2026-12-01T00:00:00.000Z");
const BLOCK_MS = 600_000;
const BLOCKS_KEPT = 5;
const DAY_MS = 24 * 3600_000;
const MORNING_MS = 5 * 60_000;
export const DAY_ENDS: Record<string, number> = { "2026-12-26": 3599, "2026-12-27": 3743, "2026-12-28": 3887, "2026-12-29": 4031, "2026-12-30": 4175 };

export const hashOf = (slot: number): string => Keypair.fromSeed(Buffer.alloc(32, slot % 251)).publicKey.toBase58();
export const rootOf = (slot: number): string => (slot % 251).toString(16).padStart(2, "0").repeat(32);

export type Clock = { t: number };
type Node = { url: string; asked: string[]; stop: () => void };
export type Said = { slot?: number; from?: number; [field: string]: unknown };
type Signed = { message: string; signature: string };
type Keeping = { clock?: Clock; since?: string; file?: string; maxBytes?: number; nodeUrl?: string | (() => string) };
type Kept = { reports: OpenReports; clock: Clock; file: string; byDay: string; today: string; node: Node; said: string[]; until: (time: string) => Promise<void>; reopened: (over?: { maxBytes?: number }) => Promise<OpenReports> };
export type Machine = { key: string; signs: (body: object) => Signed; daily: (day: string, said?: Said) => Signed; differing: (day: string, slot: number, said?: Said) => Signed; old: (at: number, said?: Said) => Signed };

const nextMorning = (now: number): number => (Math.floor((now - MORNING_MS) / DAY_MS) + 1) * DAY_MS + MORNING_MS;
export const at = (time: string): Clock => ({ t: Date.parse(`${time}:00.000Z`) });

async function aNode(t: Pick<TestContext, "after">, clock: Clock): Promise<Node> {
  const asked: string[] = [];
  const answer = async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    const { method, params } = JSON.parse(Buffer.concat(await req.toArray()).toString("utf8"));
    asked.push(method);
    const tip = Math.floor((clock.t - BEGAN) / BLOCK_MS);
    const slot: number = params[0];
    const isKept = slot <= tip && slot >= tip - BLOCKS_KEPT;
    const block = isKept ? { blockhash: hashOf(slot), blockTime: (BEGAN + slot * BLOCK_MS) / 1000, neuron: { stateRoot: rootOf(slot) } } : null;
    const answers: Record<string, unknown> = { getSlot: tip, getFirstAvailableBlock: Math.max(0, tip - BLOCKS_KEPT), getBlock: block };
    res.end(JSON.stringify({ result: answers[method] }));
  };
  const server = http.createServer((req, res) => void answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const stop = (): void => {
    server.close();
    server.closeAllConnections();
  };
  t.after(stop);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked, stop };
}

export async function keeping(t: TestContext, { clock = at("2026-12-28T09:00"), since = `${new Date(clock.t).toISOString().slice(0, 10)}T00:05`, file = path.join(dataDirWith(t), "operators.jsonl"), maxBytes = 1e9, nodeUrl }: Keeping = {}): Promise<Kept> {
  const node = await aNode(t, clock);
  const said: string[] = [];
  const reopened = (over: { maxBytes?: number } = {}): Promise<OpenReports> => openReports({ file, maxBytes, oddAfter: 3, chain: CHAIN, nodeUrl: typeof nodeUrl === "function" ? nodeUrl : () => nodeUrl ?? node.url, now: () => clock.t, log: (line) => said.push(line), ...over });
  const start = file.slice(0, -".jsonl".length);
  const wanted = clock.t;
  clock.t = Math.min(wanted, at(since).t);
  const reports = await reopened();
  const runUntil = async (end: number): Promise<void> => {
    while (nextMorning(clock.t) <= end) {
      clock.t = nextMorning(clock.t);
      await reports.noteDayEnd();
    }
    clock.t = end;
  };
  const until = (time: string): Promise<void> => runUntil(at(time).t);
  await runUntil(wanted);
  return { reports, until, clock, file, byDay: `${start}-by-day.jsonl`, today: `${start}-today.jsonl`, node, said, reopened };
}

export function machine(kp = Keypair.generate()): Machine {
  const key = kp.publicKey.toBase58();
  const signs = (body: object): Signed => {
    const message = `${HEADING}\n${JSON.stringify(body)}`;
    return { message, signature: Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64") };
  };
  const about = (slot: number, from: number) => ({ genesis: CHAIN, key, slot, blockhash: hashOf(slot), stateRoot: rootOf(slot), from, checked: slot - from });
  const daily = (day: string, { slot = DAY_ENDS[day] ?? 0, from = 1000, ...said }: Said = {}): Signed => signs({ v: 5, ...about(slot, from), day, since: "2026-12-07", software: "neuron-node 0.2.0", ...said });
  const differing = (day: string, slot: number, said: Said = {}): Signed => daily(day, { slot: slot - 1, disagrees: { slot, parts: [{ what: "blockhash" }] }, ...said });
  const old = (now: number, { slot = 3940, from = 1000, ...said }: Said = {}): Signed =>
    signs({ v: 1, ...about(slot, from), since: 1797000000, software: "neuron-node 0.1.0", at: Math.floor(now / 1000), ...said });
  return { key, signs, daily, differing, old };
}

export const takes = async (reports: OpenReports, ...signed: Signed[]): Promise<TakenReport[]> => {
  const taken: TakenReport[] = [];
  for (const one of signed) taken.push(await reports.take(one, CALLER));
  return taken;
};
