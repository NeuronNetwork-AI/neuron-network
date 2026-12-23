import type { FastifyReply } from "fastify";
import { MAX_CALLS } from "./schemas.ts";

export const REFUSALS = {
  size: { status: 413, code: -32600, message: "Request too large" },
  json: { status: 400, code: -32700, message: "Parse error" },
  batch: { status: 400, code: -32600, message: `Send 1 to ${MAX_CALLS} calls at a time` },
  rate: { status: 429, code: 429, message: "Too many requests; try again in a few seconds" },
  silent: { status: 502, code: -32000, message: "The chain isn't answering right now" },
} as const;

export const rpcError = (id: unknown, { code, message }: { code: number; message: string }) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export function refuse(reply: FastifyReply, why: keyof typeof REFUSALS, id: unknown = null): FastifyReply {
  return reply.code(REFUSALS[why].status).send(rpcError(id, REFUSALS[why]));
}
