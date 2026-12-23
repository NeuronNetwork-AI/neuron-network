import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Allowed } from "./allowance.ts";

export { allowance } from "./allowance.ts";
export type { Allowed } from "./allowance.ts";
export { pass, refuse } from "./pass.ts";
export { guarded, stopTaking } from "./requests.ts";

const POST_MAX_BYTES = 4096;
const LOG_CHUNK_BYTES = 256 * 1024;
const LOG_READ_CALLS = 10;
const NEWLINE = 10;

export type Posted = { body: Record<string, unknown> } | { status: 400 | 413 };

export type ServedLog = { file: string | null; name: string; none: string; allowed: Allowed };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function postedObject(req: IncomingMessage, max = POST_MAX_BYTES): Promise<Posted> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > max) return { status: 413 };
    chunks.push(chunk);
  }
  const body = parsed(Buffer.concat(chunks).toString("utf8"));
  return isObject(body) ? { body } : { status: 400 };
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

export const VIEWER_HEADERS = ["x-real-ip", "x-forwarded-for"] as const;

export function clientOf(req: Pick<IncomingMessage, "headers" | "socket">): string {
  const passedOn = String(VIEWER_HEADERS.map((name) => req.headers[name]).find(Boolean) ?? "");
  return passedOn.split(",")[0]?.trim() || req.socket.remoteAddress || "?";
}

function readChunk(file: string, from: number, length: number): Buffer {
  const chunk = Buffer.alloc(length);
  const fd = fs.openSync(file, "r");
  try {
    fs.readSync(fd, chunk, 0, length, from);
  } finally {
    fs.closeSync(fd);
  }
  return chunk;
}

export function sendLog(req: IncomingMessage, res: ServerResponse, { file, name, none, allowed }: ServedLog): void {
  if (!file || !fs.existsSync(file)) return sendJson(res, 404, { error: "none", message: none });
  if (!allowed(clientOf(req), LOG_READ_CALLS)) return sendJson(res, 429, { error: "rate", message: "Too many requests; try again in a few seconds" });
  const size = fs.statSync(file).size;
  const from = Number(new URLSearchParams((req.url ?? "").split("?")[1] ?? "").get("from") || 0);
  if (!Number.isInteger(from) || from < 0 || from > size) return sendJson(res, 416, { error: "range", message: `The log is ${size} bytes long.` });
  const chunk = readChunk(file, from, Math.min(LOG_CHUNK_BYTES, size - from));
  const wholeLinesEnd = chunk.lastIndexOf(NEWLINE) + 1;
  res.writeHead(200, {
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-store",
    [`X-${name}-Next`]: String(from + wholeLinesEnd),
    [`X-${name}-Size`]: String(size),
    "Access-Control-Expose-Headers": `X-${name}-Next, X-${name}-Size`,
  });
  res.end(chunk.subarray(0, wholeLinesEnd));
}
