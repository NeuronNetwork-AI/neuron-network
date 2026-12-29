import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { RpcError, Unreachable } from "./errors.ts";

export const MAX_TX_VERSION = 1;
const CALLS_PER_REQUEST = 25;

export type RpcCall = readonly [method: string, params: readonly unknown[]];

export type RpcAnswer =
  | { readonly ok: true; readonly result: unknown }
  | { readonly ok: false; readonly error: RpcError };

export type Rpc = {
  readonly batch: (calls: readonly RpcCall[]) => Promise<RpcAnswer[]>;
  readonly call: (method: string, params?: readonly unknown[]) => Promise<unknown>;
};

export type RpcLink = {
  readonly endpoint: string;
  readonly token: string;
  readonly fetch: (url: string, request: RequestInit) => Promise<Response>;
  readonly deadline: () => AbortSignal | null;
};

type Request = { readonly jsonrpc: "2.0"; readonly id: number } & {
  readonly method: string;
  readonly params: readonly unknown[];
};

async function post(link: RpcLink, chunk: readonly Request[]): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (link.token) headers["Authorization"] = `Bearer ${link.token}`;
  const body = JSON.stringify(chunk.length === 1 ? chunk[0] : chunk);
  try {
    const request = { method: "POST", headers, body, signal: link.deadline() };
    return await link.fetch(link.endpoint, request);
  } catch {
    throw new Unreachable();
  }
}

async function replies(response: Response): Promise<readonly unknown[]> {
  if (response.status === 401) {
    throw new RpcError("This network needs an access token (401). Add it under Other….", 401);
  }
  if (!response.ok) {
    throw new RpcError(`The network answered HTTP ${response.status}.`, response.status);
  }
  try {
    const json: unknown = await response.json();
    return Array.isArray(json) ? json : [json];
  } catch {
    throw new Unreachable();
  }
}

function answerFrom(reply: unknown): RpcAnswer {
  if (!isRecord(reply)) return { ok: false, error: new RpcError("No response", -1) };
  const failure = reply["error"];
  if (!failure) return { ok: true, result: reply["result"] };
  const { message, code } = isRecord(failure) ? failure : {};
  const error = new RpcError(isText(message) ? message : "", isCount(code) ? code : 0);
  return { ok: false, error };
}

async function sendChunk(link: RpcLink, chunk: readonly Request[]): Promise<RpcAnswer[]> {
  const got = await replies(await post(link, chunk));
  const byId = new Map(got.map((reply) => [isRecord(reply) ? reply["id"] : null, reply]));
  return chunk.map(({ id }) => answerFrom(byId.get(id)));
}

export function createRpc(link: RpcLink): Rpc {
  let nextId = 1;
  const batch = async (calls: readonly RpcCall[]) => {
    const answers: RpcAnswer[] = [];
    for (let i = 0; i < calls.length; i += CALLS_PER_REQUEST) {
      const chunk = calls
        .slice(i, i + CALLS_PER_REQUEST)
        .map(([method, params]) => ({ jsonrpc: "2.0" as const, id: nextId++, method, params }));
      answers.push(...(await sendChunk(link, chunk)));
    }
    return answers;
  };
  const call = async (method: string, params: readonly unknown[] = []) => {
    const [answer] = await batch([[method, params]]);
    if (!answer) throw new RpcError("No response", -1);
    if (!answer.ok) throw answer.error;
    return answer.result;
  };
  return { batch, call };
}

export function resultOf(answer: RpcAnswer | undefined): unknown {
  return answer?.ok ? answer.result : undefined;
}
