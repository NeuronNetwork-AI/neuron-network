import http from "node:http";
import { text } from "node:stream/consumers";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";
import D from "../../site/checkup/detect.js";
import type { InstructionInfo, TokenAccount, TokenAccountInfo, Transaction } from "../../site/checkup/detect.js";
import type { Findings, Scan } from "../server.ts";

type Reply = { result?: unknown; error?: { code: number; message: string }; status?: number; raw?: string };
type Answers = {
  getAccountInfo: () => Reply;
  getTokenAccountsByOwner: (params: [wallet: string, by: { programId: string }]) => Reply;
  getTransactionsForAddress: () => Reply;
  getSignaturesForAddress: () => Reply;
  getTransaction: (params: [signature: string]) => Reply;
  getLatestBlockhash: () => Reply;
};
type Move = { program: string; parsed: { type: string; info: InstructionInfo & { source: string; destination: string } } };
export type Body = Scan & Findings & { error: string; ok: boolean; scansToday: number; cap: number };
export type Answered = { status: number; body: Body };
type Visitor = { send: (path: string, init?: RequestInit) => Promise<Answered>; post: (path: string, body: unknown) => Promise<Answered>; scan: (address?: string) => Promise<Answered> };
export type Checkup = Visitor & { calls: string[]; rpc: http.Server; logged: () => string };

export const made = (start: string, filler: string, end: string): string => `${start}${filler.padEnd(36, "a")}${end}`;
export const WALLET = made("7xKp", "w", "9aF2");
export const REAL = made("4Kqm", "real", "Zt7P");

export const transfer = (source: string, destination: string, lamports: number): Move => ({ program: "system", parsed: { type: "transfer", info: { source, destination, lamports } } });

export const tokenAccount = (pubkey: string, info: Partial<TokenAccountInfo> = {}, program = D.TOKEN): TokenAccount => ({
  pubkey,
  account: { owner: program, lamports: 2039280, data: { parsed: { type: "account", info: { mint: D.WSOL, owner: WALLET, tokenAmount: { amount: "0", decimals: 9 }, ...info } } } },
});

export const delegated = (n: number, program: string): TokenAccount => tokenAccount(made("Acct", `n${n}z`, "1111"), { delegate: made("De1g", "x", "1111"), delegatedAmount: { amount: "5" } }, program);

export function transaction(sig: string, time: number, signer: string, instructions: Move[]): Transaction {
  const touched = instructions.flatMap((i) => [i.parsed.info.source, i.parsed.info.destination]);
  const keys = [...new Set([signer, ...touched])].map((pubkey) => ({ pubkey, signer: pubkey === signer }));
  return { slot: time, blockTime: time, meta: { err: null }, transaction: { signatures: [sig], message: { accountKeys: keys, instructions } } };
}

export const paid = (sig: string, time: number, to = REAL): Transaction => transaction(sig, time, WALLET, [transfer(WALLET, to, 5_000_000_000)]);
export const dusted = (sig: string, time: number, from: string): Transaction => transaction(sig, time, from, [transfer(from, WALLET, 1)]);

const emptyWallet: Answers = {
  getAccountInfo: () => ({ result: { value: null } }),
  getTokenAccountsByOwner: () => ({ result: { value: [] } }),
  getTransactionsForAddress: () => ({ result: { data: [] } }),
  getSignaturesForAddress: () => ({ result: [] }),
  getTransaction: () => ({ result: null }),
  getLatestBlockhash: () => ({ result: { value: { blockhash: D.SYSTEM, lastValidBlockHeight: 99 } } }),
};

const listening = (server: http.Server) => new Promise<string>((done) => server.on("listening", () => done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

export function stop(server: http.Server): void {
  server.closeAllConnections();
  server.close();
}

async function fakeSolana(answers: Partial<Answers>) {
  const calls: string[] = [];
  const table = { ...emptyWallet, ...answers };
  const server = http.createServer(async (req, res) => {
    const { method, params }: { method: keyof Answers; params: unknown } = JSON.parse(await text(req));
    calls.push(method);
    const reply = (table[method] as (params: unknown) => Reply)(params);
    res.writeHead(reply.status || 200, { "content-type": "application/json" });
    res.end(reply.raw ?? JSON.stringify({ jsonrpc: "2.0", id: 1, ...reply }));
  });
  server.listen(0, "127.0.0.1");
  return { server, calls, url: await listening(server) };
}

let copies = 0;
export const freshServer = (): Promise<typeof import("../server.ts")> => import(`../server.ts?copy=${++copies}`);

async function startWith(settings: Record<string, string>): Promise<http.Server> {
  const before = { ...process.env };
  Object.assign(process.env, settings);
  try {
    return (await freshServer()).start(0);
  } finally {
    process.env = before;
  }
}

function visitor(url: string): Visitor {
  const send = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(`${url}/checkup/${path}`, init);
    return { status: r.status, body: (await r.json()) as Body };
  };
  const post = (path: string, body: unknown) => send(path, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
  const scan = (address = WALLET) => post("scan", { address });
  return { send, post, scan };
}

export async function checkup(t: TestContext, answers: Partial<Answers> = {}, env: Record<string, string> = {}): Promise<Checkup> {
  const solana = await fakeSolana(answers);
  t.mock.method(console, "log", () => {});
  const errors = t.mock.method(console, "error", () => {});
  const server = await startWith({ CHECKUP_RPC: solana.url, CHECKUP_DAILY_SCANS: "2000", HELIUS_API_KEY: "", ...env });
  t.after(() => {
    stop(server);
    stop(solana.server);
  });
  const logged = () => errors.mock.calls.map((c) => c.arguments.join(" ")).join("\n");
  return { ...visitor(await listening(server)), calls: solana.calls, rpc: solana.server, logged };
}
