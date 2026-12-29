import { ed25519 } from "@noble/curves/ed25519";
import { Keypair } from "@solana/web3.js";
import { Operators } from "../operators.ts";
import type { Limits, LoggedReport, ShownOperator } from "../operators.ts";
import { HEADING } from "../report.ts";

export const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
export const MINUTE = 60_000;
const hashOf = (slot: number): string => Keypair.fromSeed(Buffer.alloc(32, slot % 251)).publicKey.toBase58();
const rootOf = (slot: number): string => (slot % 251).toString(16).padStart(2, "0").repeat(32);

export const differsAt = (slot: number) => ({ v: 5, disagrees: { slot, parts: [{ what: "blockhash" }] } });

type Clock = { t: number };
type Told = { from?: number; differs?: number; after?: number; chain?: string; madeAt?: number; extra?: object };
type Bench = { operators: Operators; clock: Clock; make: () => Operators };
type OneOperator = { key: string; report: (slot: number, told?: Told) => Promise<void>; listed: (told?: Told) => Promise<void>; row: (list?: Operators) => ShownOperator | undefined };

export function setup(limits?: Partial<Limits>): Bench {
  const clock = { t: Date.parse("2026-12-11T12:00:00.000Z") };
  const make = (): Operators => new Operators({ chain: CHAIN, ...(limits && { limits }), tip: async () => 5000, block: async (slot) => ({ blockhash: hashOf(slot), stateRoot: rootOf(slot) }), now: () => clock.t });
  return { operators: make(), clock, make };
}

export function operator(operators: Operators, clock: Clock, log: LoggedReport[] = []): OneOperator {
  const kp = Keypair.generate();
  const key = kp.publicKey.toBase58();
  const report = async (slot: number, { from = 4000, differs, after = 10 * MINUTE, chain = CHAIN, madeAt = 0, extra = {} }: Told = {}): Promise<void> => {
    clock.t += after;
    const body = { v: 1, genesis: chain, key, slot, blockhash: hashOf(slot), stateRoot: rootOf(slot), since: 1797000000, from, checked: slot - from, software: "neuron-node 0.1.0", at: Math.floor(clock.t / 1000) + madeAt, ...(differs === undefined ? {} : differsAt(differs)), ...extra };
    const message = `${HEADING}\n${JSON.stringify(body)}`;
    const signature = Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64");
    const entry = await operators.take({ message, signature }, key);
    operators.taken(entry);
    log.push(entry);
  };
  const listed = async (told: Told = {}): Promise<void> => {
    for (const slot of [4980, 4981, 4982]) await report(slot, told);
  };
  const row = (list = operators): ShownOperator | undefined => list.list().list.find((shown) => shown.key === key);
  return { key, report, listed, row };
}

export async function twoListed(log?: LoggedReport[]): Promise<Bench & { a: OneOperator; b: OneOperator }> {
  const { operators, clock, make } = setup();
  const [a, b] = [operator(operators, clock, log), operator(operators, clock, log)];
  await a.listed();
  await b.listed();
  return { operators, clock, make, a, b };
}
