import { Keypair } from "@solana/web3.js";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { createApi, logOf } from "../../../contract/index.ts";
import { operatorsRoutes } from "../../index.ts";
import type { OperatorsParts } from "../../index.ts";
import { DownloadAnswers, LinkAnswers, ListAnswers, MachinesSignInAnswers, MineAnswers, ReportAnswers, SignOutAnswers, StatusAnswers, WorkAnswers, CardsAnswers } from "../../schemas.ts";

type Ending = Pick<TestContext, "after">;
type Answers = Record<number, { parse: (body: unknown) => unknown }>;
type Asked = { method: string | undefined; url: string | undefined; headers: http.IncomingHttpHeaders; bytes: Buffer };
type Request = { method?: string; at: string; headers?: http.OutgoingHttpHeaders; body?: string | Buffer; length?: number };
type Answer = { status: number; headers: http.IncomingHttpHeaders; text: string };
export type Given = Partial<OperatorsParts> & { answer?: (req: http.IncomingMessage, res: http.ServerResponse) => unknown };

export const CALLER = "9.9.9.9";
const ANSWERS: [method: string, at: RegExp, answers: unknown][] = [
  ["GET", /^\/feed\/operators$/, logOf("Operators").response],
  ["POST", /^\/feed\/operators$/, ReportAnswers],
  ["GET", /^\/feed\/operators\/list$/, ListAnswers],
  ["GET", /^\/feed\/operators\/cards$/, CardsAnswers],
  ["GET", /^\/feed\/operators\/status$/, StatusAnswers],
  ["POST", /^\/feed\/operators\/link$/, LinkAnswers],
  ["POST", /^\/feed\/operators\/mine$/, MineAnswers],
  ["POST", /^\/feed\/operators\/sign-in$/, MachinesSignInAnswers],
  ["POST", /^\/feed\/operators\/sign-out$/, SignOutAnswers],
  ["POST", /^\/sync\/work\//, WorkAnswers],
  ["GET", /^\/sync(\/|$)/, DownloadAnswers],
];

function readAsRefusal(method: string, at: string, { status, text }: Answer): void {
  const found = ANSWERS.find(([its, where]) => its === method && where.test(at.split("?")[0] ?? ""));
  const answer = (found?.[2] as Answers | undefined)?.[status];
  if (!answer) throw new Error(`${method} ${at} has no ${status} in the contract`);
  answer.parse(JSON.parse(text));
}

export const reportsFrom = (part: object) => part as NonNullable<OperatorsParts["reports"]>;
export const COLLECTING = reportsFrom({ file: () => null, take: async () => ({}), list: () => [], pending: () => [], info: () => ({ operators: 0, active: 0, reports: 0 }) });

export const address = (): string => Keypair.generate().publicKey.toBase58();

async function listening(t: Ending, handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function nodeAnswering(t: Ending, answer: NonNullable<Given["answer"]>): Promise<{ url: string; asked: Asked[] }> {
  const asked: Asked[] = [];
  const url = await listening(t, async (req, res) => {
    const chunks: Buffer[] = [];
    req.on("error", () => {});
    req.on("data", (chunk) => chunks.push(chunk));
    if (req.method === "POST") await new Promise((resolve) => req.on("close", resolve).on("end", resolve));
    asked.push({ method: req.method, url: req.url, headers: req.headers, bytes: Buffer.concat(chunks) });
    answer(req, res);
  });
  return { url, asked };
}

export function dataDirWith(t: Ending, files: Record<string, unknown> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-operators-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, kept] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), typeof kept === "string" ? kept : JSON.stringify(kept));
  return dir;
}

function sending(url: string, { method = "GET", at, headers = {}, body, length }: Request): { req: http.ClientRequest; answer: Promise<Answer> } {
  const said = length === undefined ? {} : { "Content-Length": length };
  const req = http.request(url + at.replace(/^[^/]/, "/$&"), { method, path: at, headers: { "X-Real-IP": CALLER, ...said, ...headers } });
  const answer = new Promise<Answer>((resolve, reject) => {
    req.on("error", reject);
    req.on("response", (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
    });
  });
  if (body !== undefined) req.write(body);
  if (length === undefined) req.end();
  return { req, answer };
}

export async function served(t: Ending, { answer = (_req, res) => res.end("{}"), ...parts }: Given = {}) {
  const node = await nodeAnswering(t, answer);
  const costs: [client: string, calls: number][] = [];
  const logged: string[] = [];
  const operators = operatorsRoutes({
    allowed: (client, calls) => costs.push([client, calls]) > 0,
    nodeUrl: () => node.url,
    lane: true,
    lists: null,
    startedAt: 0,
    lastAsked: null,
    reports: null,
    lending: null,
    log: (line) => logged.push(line),
    ...parts,
  });
  const api = createApi({ features: [operators], log: (line) => logged.push(line) });
  await api.ready();
  const url = await listening(t, (req, res) => api.answer(req, res));
  const send = (request: Request) => sending(url, request);
  const ask = async (method: string, at: string, given: Omit<Request, "method" | "at"> = {}) => {
    const askedBefore = node.asked.length;
    const { status, headers, text } = await send({ method, at, ...given }).answer;
    const isOurs = status === 502 || node.asked.length === askedBefore;
    if (status >= 400 && text && isOurs) readAsRefusal(method, at, { status, headers, text });
    return { status, headers, text, body: headers["content-type"] === "application/json" ? JSON.parse(text) : text };
  };
  return { url, ask, send, asked: node.asked, costs, logged };
}
