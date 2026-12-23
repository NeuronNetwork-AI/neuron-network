import fs from "node:fs";
import path from "node:path";
import { Keypair, PublicKey } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import { PROGRAM_ID } from "../../../../../packages/lane-client/lane.ts";
import * as modelClient from "../../../../../packages/model-client/index.ts";
import type { ChatModel, LocalNode, ModelFile, NodeOptions } from "../../../../../packages/model-client/index.ts";

type Rules = { authority: PublicKey; maxPositions: number };
export type World = {
  steps: string[];
  started: NodeOptions[];
  registered: Map<string, Buffer>;
  slot: number;
  lamports: number;
  hasProgram: boolean;
  stops: boolean;
  rules: Rules | null;
  breaks: string | null;
};

export const MODEL = { name: "told-in-tests", fingerprint: "ab", blob: "/weights/told.nllm", blob_len: 9, max_seq: 512, bos: 1, vocab: [[1]], parts: [1] } as ModelFile;

export const world = (given: Partial<World> = {}): World => ({ steps: [], started: [], registered: new Map(), slot: 0, lamports: 0, hasProgram: true, stops: true, rules: null, breaks: null, ...given });

function rulesAccount({ authority, maxPositions }: Rules): { owner: PublicKey; data: Buffer } {
  const data = Buffer.alloc(64);
  data.write("NLRU");
  data.writeBigUInt64LE(BigInt(maxPositions), 16);
  authority.toBuffer().copy(data, 32);
  return { owner: PROGRAM_ID, data };
}

const key = (seed: number): Keypair => Keypair.fromSeed(new Uint8Array(32).fill(seed));
export const [PAYER, PROGRAM, ON_CHAIN] = [key(1), key(2).publicKey, key(3).publicKey];

function nodeOf(told: World, { postQuantumKeys, lane }: NodeOptions): LocalNode {
  let isUp = true;
  let ended = (): void => {};
  const done = new Promise<void>((resolve) => (ended = resolve));
  const connection = {
    getSlot: async () => (told.slot += 4),
    getBalance: async () => told.lamports,
    getAccountInfo: async () => told.rules && rulesAccount(told.rules),
  };
  const run = told.started.length;
  return {
    url: `http://node.test/${run}`,
    connection: connection as unknown as Connection,
    payer: PAYER,
    program: PROGRAM,
    models: [ON_CHAIN],
    genesis: { genesis_blockhash: `genesis ${run}`, genesis_state_root: "root", genesis_time: 7 },
    fresh: true,
    reason: null,
    postQuantumFrom: postQuantumKeys ? 12 : null,
    laneFrom: lane ? 11 : null,
    done,
    isRunning: () => isUp,
    stop: () => {
      told.steps.push("stop the node");
      if (!told.stops) return;
      isUp = false;
      setImmediate(ended);
    },
  };
}

export function clientOf(told: World) {
  const step = (name: string): void => {
    told.steps.push(name);
    if (told.breaks === name) throw new Error(`${name} was made to fail`);
  };
  class Llm {
    readonly connection: Connection;
    readonly payer: Keypair;
    readonly info: modelClient.LlmModel;
    readonly maxTxBytes: number;
    readonly pollMs: number;
    readonly pq: Map<string, modelClient.pq.PqKey>;
    stepPayer: Keypair;

    constructor(connection: Connection, payer: Keypair, _program: PublicKey | string, info: modelClient.LlmModel, { maxTxBytes = 0, pollMs = 100, pq = new Map(), stepPayer = payer }: ConstructorParameters<typeof modelClient.Llm>[4] = {}) {
      [this.connection, this.payer, this.info, this.maxTxBytes, this.pollMs, this.pq, this.stepPayer] = [connection, payer, info, maxTxBytes, pollMs, pq, stepPayer];
    }

    async requirePq(owner: Keypair, { keyHash }: modelClient.pq.PqKey): Promise<void> {
      step("require a post-quantum key");
      told.registered.set(owner.publicKey.toBase58(), keyHash);
    }

    async fundStepPayer(): Promise<void> {
      step("fund the key that pays for Steps");
    }

    async sendAll(_builders: unknown, what: string): Promise<void> {
      step(what);
    }
  }
  return {
    startLocalNode: async (options: NodeOptions): Promise<LocalNode> => {
      step("start the node");
      told.started.push(options);
      fs.mkdirSync(path.join(options.work, "data"), { recursive: true });
      return nodeOf(told, options);
    },
    Llm,
    ChatModel: { at: async (_info: ModelFile, program: PublicKey, address: PublicKey) => ({ program, address, parts: [], vocab: [] }) as unknown as ChatModel },
    pq: {
      PqKey: modelClient.pq.PqKey,
      load: modelClient.pq.load,
      isActive: async () => told.hasProgram,
      readRecord: async (_connection: Connection, owner: PublicKey) => {
        const keyHash = told.registered.get(owner.toBase58());
        return keyHash ? { keyHash, required: true } : null;
      },
    },
  };
}
