import path from "node:path";
import { CHAIN } from "../../../packages/model-client/index.cjs";
import type { NodeStorage } from "../../../packages/model-client/index.cjs";
import type { LaneSettings } from "./lane.ts";
import { wholeNumber } from "./options.ts";
import type { Options } from "./options.ts";

const WORK = "target/terminal";
const ARCHIVE_BYTES = 20e9;

export type SequencerKey = { file: string } | { text: string };
export type Settlement = { chainId: number; everyBlocks: number; key: SequencerKey };
export type ChainSettings = { work: string; workNamed: string; keep: boolean; storage: NodeStorage | null; settlement: Settlement | null; postQuantumKeys: boolean; lane: LaneSettings | null };

function storageOf(options: Options): NodeStorage {
  return {
    snapshot_every_slots: wholeNumber(options, "SNAPSHOT_EVERY_SLOTS", { fallback: 1000, least: 1 }),
    snapshots_keep: 3,
    archive_max_bytes: wholeNumber(options, "ARCHIVE_MAX_BYTES", { fallback: ARCHIVE_BYTES, least: 0 }),
  };
}

function settlementOf(options: Options, keep: boolean): Settlement | null {
  if (!options.variable("SETTLEMENT_RPC_URL")) return null;
  if (!keep) throw new Error("SETTLEMENT_RPC_URL needs --keep-chain: checkpoints are of one chain that carries on");
  const file = options.variable("SETTLEMENT_SEQUENCER_KEYPAIR");
  const text = options.variable("SETTLEMENT_SEQUENCER_KEY");
  if (!file && !text) throw new Error("SETTLEMENT_RPC_URL is set but not the sequencer's key (SETTLEMENT_SEQUENCER_KEY or SETTLEMENT_SEQUENCER_KEYPAIR)");
  return {
    chainId: wholeNumber(options, "SETTLEMENT_CHAIN_ID", { fallback: 1, least: 0 }),
    everyBlocks: wholeNumber(options, "SETTLEMENT_EVERY_BLOCKS", { fallback: 150, least: 1 }),
    key: file ? { file } : { text: (text ?? "").trim() },
  };
}

export function chainOf(options: Options): Omit<ChainSettings, "lane"> {
  const workNamed = options.variable("TERMINAL_WORK") ?? WORK;
  const keep = options.isOn("keep-chain", "TERMINAL_KEEP_CHAIN");
  return {
    work: path.resolve(CHAIN, workNamed),
    workNamed,
    keep,
    storage: keep ? storageOf(options) : null,
    settlement: settlementOf(options, keep),
    postQuantumKeys: options.isOn("post-quantum-keys", "POST_QUANTUM_KEYS"),
  };
}
