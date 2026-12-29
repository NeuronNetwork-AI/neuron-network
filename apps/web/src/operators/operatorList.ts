import { isRecord } from "../server/records.ts";
import type { JsonRecord } from "../server/records.ts";
import type { Server } from "../server/Server.ts";
import { parseChecker } from "./checker.ts";
import type { Checker } from "./checker.ts";
import { listIn, readable, textOr } from "./fields.ts";
import { parseWriter } from "./writer.ts";
import type { Writer } from "./writer.ts";

const CALL = { path: "/feed/operators/list", timeoutMs: 10_000 };

export type Job = "writes" | "checks";

export type Pending = {
  readonly key: string;
  readonly job: Job;
  readonly since: string | null;
};

export type OperatorList = {
  readonly at: string;
  readonly count: number;
  readonly reports: number;
  readonly checkers: readonly Checker[];
  readonly writers: readonly Writer[];
  readonly pending: readonly Pending[];
};

export type OperatorListAnswer =
  | { readonly kind: "listed"; readonly list: OperatorList }
  | { readonly kind: "not-collected" | "unreachable" };

const UNREACHABLE = { kind: "unreachable" } as const;

function parsePending(pending: unknown): Pending | null {
  if (!isRecord(pending)) return null;
  const { key, job, since } = pending;
  if (typeof key !== "string" || (job !== "writes" && job !== "checks")) return null;
  return { key, job, since: textOr(since, null) };
}

function operatorsIn({ list, writers, pending }: JsonRecord) {
  const sent = [list, writers, pending].flatMap(listIn);
  const checkers = readable(listIn(list), parseChecker);
  const writing = readable(listIn(writers), parseWriter);
  const joining = readable(listIn(pending), parsePending);
  const isNoneReadable = checkers.length + writing.length + joining.length === 0;
  return sent.length > 0 && isNoneReadable
    ? null
    : { checkers, writers: writing, pending: joining };
}

export function parseOperatorList(answer: unknown): OperatorListAnswer {
  if (!isRecord(answer) || !Array.isArray(answer["list"])) return UNREACHABLE;
  const { at, count, reports } = answer;
  const operators = operatorsIn(answer);
  if (typeof at !== "string" || !operators) return UNREACHABLE;
  if (typeof count !== "number" || typeof reports !== "number") return UNREACHABLE;
  return { kind: "listed", list: { at, count, reports, ...operators } };
}

export async function loadOperatorList(server: Server): Promise<OperatorListAnswer> {
  try {
    const response = await server.read(CALL);
    if (response.status === 404) return { kind: "not-collected" };
    return response.ok ? parseOperatorList(await response.json()) : UNREACHABLE;
  } catch {
    return UNREACHABLE;
  }
}
