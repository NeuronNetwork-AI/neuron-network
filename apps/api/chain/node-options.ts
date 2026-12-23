import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CHAIN } from "../../../packages/model-client/index.cjs";
import type { NodeLane, NodeOptions, NodeSettlement } from "../../../packages/model-client/index.cjs";
import type { ChainSettings, LaneSettings, SequencerKey, Settlement } from "../settings/index.ts";

const PROGRAM = path.join(CHAIN, "target/deploy/neuron_llm_rollup.so");
const SITE_ON_THIS_MACHINE = ["http://localhost:4173", "http://127.0.0.1:4173"];
const TX_HISTORY_SLOTS = 5000;
const BLOCK_MS = 50;
const SOLANA = "${SETTLEMENT_RPC_URL}";
const SEQUENCER_KEY = "neuron-sequencer.json";
const OWNER_ONLY = 0o600;

function keyFile(key: SequencerKey): string {
  if ("file" in key) return key.file;
  const file = path.join(os.tmpdir(), SEQUENCER_KEY);
  fs.writeFileSync(file, key.text, { mode: OWNER_ONLY });
  return file;
}

const settlementFor = ({ chainId, everyBlocks, key }: Settlement): NodeSettlement => ({ solana_rpc_url: SOLANA, chain_id: chainId, sequencer_keypair: keyFile(key), every_blocks: everyBlocks });
const laneFor = ({ outside, ...rules }: LaneSettings): NodeLane => ({ ...rules, operators: outside && { ...outside, keepPayer: true } });

export function nodeOptions({ work, keep, storage, settlement, postQuantumKeys, lane }: ChainSettings, model: string): NodeOptions {
  return {
    work,
    programSo: PROGRAM,
    corsOrigins: SITE_ON_THIS_MACHINE,
    txHistorySlots: TX_HISTORY_SLOTS,
    blockTimeMs: BLOCK_MS,
    models: [{ path: model }],
    keep,
    storage,
    settlement: settlement && settlementFor(settlement),
    postQuantumKeys,
    lane: lane && laneFor(lane),
  };
}
