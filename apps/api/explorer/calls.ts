import type { Call, ReadAnswer } from "./lookup.ts";
import { READ_ONLY, rpcError } from "./refusals.ts";

const LOOKUPS: ReadonlySet<unknown> = new Set([
  "getAccountInfo", "getBalance", "getBlock", "getBlockHeight", "getBlockTime", "getBlocks",
  "getBlocksWithLimit", "getEpochInfo", "getFirstAvailableBlock", "getGenesisHash", "getHealth",
  "getMultipleAccounts", "getSignatureStatuses", "getSignaturesForAddress", "getSlot",
  "getTransaction", "getTransactionCount", "getVersion",
  "getConversation", "getLaneModels",
  "getAnswerProof", "getBlockHeaders",
]);
const NOTICE = "sendTransaction";
const MAX_DEPTH = 100;

export type PostedCall = { id: unknown; method: unknown; params: unknown; lookup: Call | null };

export function postedCall(posted: unknown, alsoPass: ReadonlySet<string> | undefined): PostedCall {
  const { id, method, params } = (typeof posted === "object" && posted !== null ? posted : { id: posted ? null : posted }) as { id?: unknown; method?: unknown; params?: unknown };
  const passes = typeof method === "string" && (LOOKUPS.has(method) || alsoPass?.has(method));
  return { id, method, params, lookup: passes ? [method, params] : null };
}

const isDeeperThan = (levels: number, value: unknown): boolean => typeof value === "object" && value !== null && (levels === 0 || Object.values(value).some((inner) => isDeeperThan(levels - 1, inner)));

export const isTooDeep = ({ id, params }: PostedCall): boolean => isDeeperThan(MAX_DEPTH, id) || isDeeperThan(MAX_DEPTH, params);

export const isNotice = ({ method }: PostedCall): boolean => method === NOTICE;

export function answerText({ id, lookup }: PostedCall, answer: ReadAnswer | undefined): string {
  if (!lookup || !answer) return JSON.stringify(rpcError(id, READ_ONLY));
  const said = "error" in answer ? `"error":${JSON.stringify(answer.error)}` : `"result":${answer.json}`;
  return `{"jsonrpc":"2.0","id":${JSON.stringify(id ?? null)},${said}}`;
}
