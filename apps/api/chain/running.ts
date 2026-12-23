import path from "node:path";
import { LaneSession } from "../../../packages/lane-client/lane.ts";
import * as modelClient from "../../../packages/model-client/index.cjs";
import type { ChatModel, ModelFile } from "../../../packages/model-client/index.cjs";
import type { ChainSettings } from "../settings/index.ts";
import { checkLane } from "./lane-rules.ts";
import { nodeOptions } from "./node-options.ts";
import type { Client, Llm, Log, Node } from "./ports.ts";
import { openStoryKeys } from "./post-quantum-keys.ts";
import type { StoryKeys } from "./post-quantum-keys.ts";
import { openReadersKey } from "./readers-key.ts";

const MAX_TX_BYTES = 64 * 1024;
const LANE_POLL_MS = 25;
const STOP_LIMIT_MS = 25_000;

type ChainGiven = { settings: ChainSettings; model: ModelFile; voices: readonly string[]; hasReaders: boolean; log?: Log; client?: Client };
export type ChainStarted = { node: Node; llm: Llm; chatsLlm: Llm; keys: StoryKeys | null; model: ChatModel };

export const dataDirOf = ({ work }: Pick<ChainSettings, "work">): string => path.join(work, "data");
export const sessionsOf = ({ lane }: Pick<ChainSettings, "lane">): typeof modelClient.StorySession => (lane ? (LaneSession as unknown as typeof modelClient.StorySession) : modelClient.StorySession);

async function start({ settings, model, voices, hasReaders, log = console.error, client = modelClient }: ChainGiven): Promise<ChainStarted> {
  const { work, lane } = settings;
  const node = await client.startLocalNode(nodeOptions(settings, model.blob));
  const llm = new client.Llm(node.connection, node.payer, node.program, model, { maxTxBytes: MAX_TX_BYTES, ...(lane ? { pollMs: LANE_POLL_MS } : {}) });
  const keys = await openStoryKeys({ node, llm, work, voices, pq: client.pq, log });
  const chatsLlm = lane && hasReaders ? await openReadersKey({ node, llm, work, isPostQuantum: keys !== null, client, log }) : llm;
  if (lane) await checkLane(node, llm, { asked: lane, log });
  const [address] = node.models;
  if (!address) throw new Error("the chain started without the story's model");
  return { node, llm, chatsLlm, keys, model: await client.ChatModel.at(model, node.program, address) };
}

export class RunningChain {
  readonly #given: ChainGiven;
  readonly #log: Log;
  #now: ChainStarted;

  constructor(given: ChainGiven, started: ChainStarted) {
    this.#given = given;
    this.#log = given.log ?? console.error;
    this.#now = started;
  }

  get now(): ChainStarted {
    return this.#now;
  }

  get url(): string {
    return this.#now.node.url;
  }

  get genesis(): string {
    return this.#now.node.genesis.genesis_blockhash;
  }

  async restart(): Promise<void> {
    this.stop();
    await this.#now.node.done;
    this.#now = await start(this.#given);
  }

  stop(): void {
    this.#now.node.stop();
  }

  async stopped(): Promise<void> {
    const { node } = this.#now;
    if (!node.isRunning()) return;
    this.stop();
    await Promise.race([node.done, new Promise((resolve) => setTimeout(resolve, STOP_LIMIT_MS))]);
    this.#log(node.isRunning() ? "the node didn't stop in time" : "the node stopped");
  }
}

export async function openChain(given: ChainGiven): Promise<RunningChain> {
  return new RunningChain(given, await start(given));
}
