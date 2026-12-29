import { isText, parseEach } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { decodeLlmAccount } from "../decode/llmAccount.ts";
import type { ModelAccount } from "../decode/llmModelAccount.ts";
import type { SessionAccount } from "../decode/llmSessionAccount.ts";
import { LLM_DEVNET, LLM_DEVNET_MODEL, LLM_DEVNET_STORY } from "../programs/labels.ts";
import type { Reading, TxSummary } from "../reading.ts";
import { MAX_TX_VERSION, resultOf } from "../rpc/client.ts";
import type { RpcAnswer } from "../rpc/client.ts";
import { methodMissing } from "../rpc/errors.ts";
import { parseHeads, parseSignatures } from "../rpc/parseAccount.ts";
import type { SignatureEntry } from "../rpc/parseAccount.ts";
import { parseBlock } from "../rpc/parseBlock.ts";
import type { Block } from "../rpc/parseBlock.ts";
import { parseNatural, parseText } from "../rpc/shapes.ts";
import { readable } from "../rpc/unreadable.ts";
import { HEAD_SLICE } from "../story/loadVocab.ts";
import { storyText } from "../story/storyText.ts";
import type { StoryText } from "../story/storyText.ts";
import { summarize } from "./summaries.ts";
import type { Pause } from "./summaries.ts";

export type NetworkStatus = {
  readonly slot: number;
  readonly height: number | undefined;
  readonly transactionCount: number | undefined;
  readonly health: "healthy" | { readonly problem: string };
  readonly version: string | undefined;
  readonly genesis: string | undefined;
};

export type RecentBlock = { readonly slot: number; readonly block: Block };

export type HomeReport = NetworkStatus &
  (
    | {
        readonly kind: "model";
        readonly model: ModelAccount | null;
        readonly story: SessionAccount | null;
        readonly opening: StoryText | null;
        readonly signatures: readonly SignatureEntry[];
        readonly summaries: readonly (TxSummary | undefined)[];
      }
    | { readonly kind: "network"; readonly blocks: readonly RecentBlock[] | "unsupported" }
  );

const statusCalls = () =>
  [
    ["getSlot", [{ commitment: "confirmed" }]],
    ["getBlockHeight", []],
    ["getTransactionCount", []],
    ["getHealth", []],
    ["getVersion", []],
    ["getGenesisHash", []],
    ["getMultipleAccounts", [[LLM_DEVNET, LLM_DEVNET_MODEL, LLM_DEVNET_STORY], HEAD_SLICE]],
    ["getSignaturesForAddress", [LLM_DEVNET, { limit: 15 }]],
  ] as const;

function versionOf(result: unknown): string | undefined {
  if (!isRecord(result)) return undefined;
  return isText(result["solana-core"]) ? result["solana-core"] : "";
}

const countOf = (answer: RpcAnswer | undefined) => parseNatural(resultOf(answer)) ?? undefined;

function statusFrom(answers: readonly RpcAnswer[]): NetworkStatus {
  const [slot, height, transactions, health, version, genesis] = answers;
  if (slot && !slot.ok) throw slot.error;
  return {
    slot: readable(parseNatural(resultOf(slot)), "latest block"),
    height: countOf(height),
    transactionCount: countOf(transactions),
    health: health && !health.ok ? { problem: health.error.message } : "healthy",
    version: versionOf(resultOf(version)),
    genesis: parseText(resultOf(genesis)) ?? undefined,
  };
}

async function openingOf(reading: Reading, session: Uint8Array, model: Uint8Array | null) {
  const source = { rpc: reading.rpc, vocabs: reading.caches.vocabs };
  const heads = { session, model: model ?? undefined };
  try {
    return await storyText(source, LLM_DEVNET_STORY, LLM_DEVNET_MODEL, heads);
  } catch {
    return null;
  }
}

function llmHead<Kind extends "model" | "session">(
  reading: Reading,
  head: Uint8Array | null | undefined,
  kind: Kind,
) {
  const account = head ? decodeLlmAccount(LLM_DEVNET, head, reading.known.directory) : null;
  const isKind = (found: typeof account): found is Extract<typeof account, { kind: Kind }> =>
    found?.kind === kind;
  return isKind(account) ? account : null;
}

async function modelHome(
  reading: Reading,
  heads: readonly (Uint8Array | null)[],
  signatures: readonly SignatureEntry[],
  pause: Pause,
) {
  const [, modelHead, storyHead] = heads;
  const summaries = await summarize(
    reading,
    signatures.map((entry) => entry.signature),
    pause,
  );
  const model = llmHead(reading, modelHead, "model");
  const story = llmHead(reading, storyHead, "session");
  const opening =
    story && storyHead ? await openingOf(reading, storyHead, modelHead ?? null) : null;
  return { kind: "model" as const, model, story, opening, signatures, summaries };
}

async function blocksAt(reading: Reading, slot: number): Promise<RecentBlock[] | "unsupported"> {
  try {
    const result = await reading.rpc.call("getBlocks", [Math.max(0, slot - 24), slot]);
    const slots = readable(parseEach(result, parseNatural), "block list").slice(-12).reverse();
    const options = {
      transactionDetails: "signatures",
      rewards: false,
      maxSupportedTransactionVersion: MAX_TX_VERSION,
    };
    const got = await reading.rpc.batch(
      slots.map((each) => ["getBlock", [each, options]] as const),
    );
    return slots.flatMap((each, i) => {
      const block = parseBlock(resultOf(got[i]));
      return block ? [{ slot: each, block }] : [];
    });
  } catch (error) {
    if (!methodMissing(error)) throw error;
    return "unsupported";
  }
}

function hasProgram(heads: RpcAnswer | undefined): (Uint8Array | null)[] | null {
  const parsed = parseHeads(resultOf(heads));
  return parsed && parsed[0] ? parsed : null;
}

export async function readHome(reading: Reading, pause: Pause): Promise<HomeReport> {
  const answers = await reading.rpc.batch(statusCalls());
  const status = statusFrom(answers);
  const heads = hasProgram(answers[6]);
  if (heads) {
    const signatures = parseSignatures(resultOf(answers[7])) ?? [];
    const report = await modelHome(reading, heads, signatures, pause);
    reading.check();
    return { ...status, ...report };
  }
  const blocks = await blocksAt(reading, status.slot);
  reading.check();
  return { ...status, kind: "network", blocks };
}
