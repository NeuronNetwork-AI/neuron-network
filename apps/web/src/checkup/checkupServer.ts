import { isText, parseEach } from "../server/parseFields.ts";
import { isRecord } from "../server/records.ts";
import type { Server, ServerCall } from "../server/Server.ts";
import { parseReport } from "./parseReport.ts";
import type { Report } from "./report.ts";

const SCAN = { path: "/checkup/scan", timeoutMs: 60_000 };
const PERMISSIONS = { path: "/checkup/permissions", timeoutMs: 30_000 };
const BLOCKHASH = { path: "/checkup/blockhash", timeoutMs: 20_000 };
const NO_ANSWER = "The check-up didn't answer. Try again in a moment.";

function reasonIn(body: unknown): string {
  const reason = isRecord(body) ? body["error"] : null;
  return isText(reason) && reason !== "" ? reason : NO_ANSWER;
}

async function answerTo(call: ServerCall, asked: () => Promise<Response>): Promise<unknown> {
  let response: Response;
  let body: unknown;
  try {
    response = await asked();
    body = await response.json();
  } catch (error) {
    throw new Error(NO_ANSWER, { cause: error });
  }
  if (!response.ok || !body) throw new Error(reasonIn(body));
  return body;
}

function understood<Value>(value: Value | null): Value {
  if (value === null) throw new Error(NO_ANSWER);
  return value;
}

export async function scanAddress(server: Server, address: string): Promise<Report> {
  const body = await answerTo(SCAN, () => server.send(SCAN, { address }));
  return understood(parseReport(body));
}

export async function readBlockhash(server: Server): Promise<string> {
  const body = await answerTo(BLOCKHASH, () => server.read(BLOCKHASH));
  const blockhash = isRecord(body) ? body["blockhash"] : null;
  return understood(isText(blockhash) ? blockhash : null);
}

function accountOf(delegate: unknown): string | null {
  const account = isRecord(delegate) ? delegate["account"] : null;
  return isText(account) ? account : null;
}

export async function readStillApproved(
  server: Server,
  address: string,
): Promise<ReadonlySet<string>> {
  const body = await answerTo(PERMISSIONS, () => server.send(PERMISSIONS, { address }));
  const delegates = isRecord(body) ? body["delegates"] : null;
  return new Set(understood(parseEach(delegates, accountOf)));
}
