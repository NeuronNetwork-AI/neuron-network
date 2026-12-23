import { MAX_CALLS } from "./lookup.ts";

export const REFUSALS = {
  size: { status: 413, code: -32600, message: "Request too large" },
  json: { status: 400, code: -32700, message: "Parse error" },
  batch: { status: 400, code: -32600, message: `Send 1 to ${MAX_CALLS} calls at a time` },
  deep: { status: 400, code: -32600, message: "The call is nested too deeply" },
  rate: { status: 429, code: 429, message: "Too many requests; try again in a few seconds" },
  silent: { status: 502, code: -32000, message: "The chain isn't answering right now" },
} as const;

export const READ_ONLY = { code: -32601, message: "Method not found: this endpoint is read-only" };
export const NO_ANSWER = { code: -32603, message: "No answer" };

export const rpcError = (id: unknown, { code, message }: { code: number; message: string }) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
