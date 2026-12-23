import type { Call, ReadAnswer } from "./lookup.ts";
import { rpcError } from "./refusals.ts";

const LOOKUPS: ReadonlySet<unknown> = new Set([
  "getAccountInfo", "getBalance", "getBlock", "getBlockHeight", "getBlockTime", "getBlocks",
  "getBlocksWithLimit", "getEpochInfo", "getFirstAvailableBlock", "getGenesisHash", "getHealth",
  "getMultipleAccounts", "getSignatureStatuses", "getSignaturesForAddress", "getSlot",
  "getTransaction", "getTransactionCount", "getVersion",
  "getConversation", "getLaneModels",
  "getAnswerProof", "getBlockHeaders",
]);
const NOTICE = "sendTransaction";
const READ_ONLY = { code: -32601, message: "Method not found: this endpoint is read-only" };

export type PostedCall = { id: unknown; method: unknown; params: unknown; lookup: Call | null };

export function postedCall(posted: unknown, alsoPass: ReadonlySet<string> | undefined): PostedCall {
  const { id, method, params } = (typeof posted === "object" && posted !== null ? posted : {}) as { id?: unknown; method?: unknown; params?: unknown };
  const passes = typeof method === "string" && (LOOKUPS.has(method) || alsoPass?.has(method));
  return { id, method, params, lookup: passes ? [method, params] : null };
}

export const isNotice = ({ method }: PostedCall): boolean => method === NOTICE;

export function answerText({ id, lookup }: PostedCall, answer: ReadAnswer | undefined): string {
  if (!lookup || !answer) return JSON.stringify(rpcError(id, READ_ONLY));
  const said = "error" in answer ? `"error":${JSON.stringify(answer.error)}` : `"result":${answer.json}`;
  return `{"jsonrpc":"2.0","id":${JSON.stringify(id ?? null)},${said}}`;
}
