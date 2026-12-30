import type { Known } from "./decode/instruction.ts";
import type { Said } from "./decode/llmSaid.ts";
import type { Instruction } from "./decode/instructionShape.ts";
import type { Phases } from "./live/phaseTypes.ts";
import type { LiveChain } from "./live/liveChain.ts";
import type { Rpc } from "./rpc/client.ts";
import type { StillWanted } from "./rpc/generation.ts";
import type { Vocabs } from "./story/loadVocab.ts";
import { promptText } from "./story/tokensText.ts";
import { DEVNET } from "./network/endpoint.ts";
import type { DescribeContext } from "./words/describe.ts";

export type TxSummary = {
  readonly instruction: Instruction | undefined;
  readonly said: Said | undefined;
  readonly failure: string | undefined;
  readonly blockTime: number | undefined;
  readonly slot: number | undefined;
};

export type CachedBlock = {
  readonly slot: number;
  readonly time: number | undefined;
  readonly transactions: number;
  readonly answers: number;
};

export type Caches = {
  readonly summaries: Map<string, TxSummary>;
  readonly blocks: Map<number, CachedBlock>;
  readonly turns: Map<string, Phases>;
  readonly vocabs: Vocabs;
};

export type Reading = {
  readonly endpoint: string;
  readonly liveEndpoint: string;
  readonly rpc: Rpc;
  readonly known: Known;
  readonly chain: LiveChain | undefined;
  readonly caches: Caches;
  readonly check: StillWanted;
};

export function createCaches(): Caches {
  return { summaries: new Map(), blocks: new Map(), turns: new Map(), vocabs: new Map() };
}

export function forgetOldChain(caches: Caches, before: string | undefined, now: string): void {
  if (before === now) return;
  caches.summaries.clear();
  caches.blocks.clear();
}

export function forgetOtherNetwork(caches: Caches): void {
  caches.blocks.clear();
  caches.turns.clear();
}

export const isLive = (reading: Reading) => reading.endpoint === reading.liveEndpoint;

export const onLane = (reading: Reading) => isLive(reading) && Boolean(reading.chain?.lane);

export const liveNow = (reading: Reading) => (isLive(reading) ? reading.chain : undefined);

export function promptOf(reading: Reading) {
  return (instruction: Instruction) => {
    const laneModel = onLane(reading) ? reading.chain?.model : undefined;
    return promptText(instruction, reading.caches.vocabs, laneModel);
  };
}

export function describeContext(reading: Reading): DescribeContext {
  return {
    onDevnet: reading.endpoint === DEVNET,
    shared: Boolean(reading.chain?.shared),
    promptOf: promptOf(reading),
  };
}
