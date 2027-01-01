import { PublicKey } from "@solana/web3.js";
import type { Keypair } from "@solana/web3.js";
import { laneSlot } from "../../../packages/model-client/index.ts";
import { gateKey, operatorKeys } from "../operators/index.ts";
import type { Options } from "./options.ts";

const GATE_KEY = "The gate key (LANE_GATE_KEY_FILE or LANE_GATE_KEY)";
const GATE_SECONDS = 30;
const GATE_SECONDS_MOST = 120;
const SECOND_MS = 1000;
const LONGEST_ANSWERS = 2 ** 20;
const OLDEST = /^\d+\.\d+\.\d+ from \d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const SLOT = /^\d+$/;

type LetIn = { keys: string[]; inviteKey: string | null };
export type BiggerModels = { from: number | null };
export type LendingSettings = { key: Keypair; everyMs: number; first: string[] };
export type LaneSettings = {
  gpu: boolean;
  authority: string | null;
  from: number | null;
  maxPositions: number | null;
  oldest: string | null;
  models: string[] | null;
  biggerModels: BiggerModels | null;
  outside: (LetIn & { writeHere: boolean; gateKey: string | null; site: string | null }) | null;
};

function addressIn(options: Options, name: string): string | null {
  const text = options.variable(name);
  if (text === undefined) return null;
  try {
    return new PublicKey(text).toBase58();
  } catch {
    throw new Error(`${name} is a key's address, and what it holds isn't one`);
  }
}

function machinesLetIn(options: Options): LetIn | null {
  const keys = operatorKeys(options.variable("LANE_OPERATORS"));
  const inviteKey = addressIn(options, "LANE_INVITE_KEY");
  return keys.length || inviteKey ? { keys, inviteKey } : null;
}

function gateSeconds(options: Options): number {
  const text = options.variable("LANE_GATE_SECONDS");
  const seconds = Number(text ?? GATE_SECONDS);
  if (!(seconds >= 1 && seconds <= GATE_SECONDS_MOST)) throw new Error(`LANE_GATE_SECONDS is how often the node is told which wallets pass, from 1 to ${GATE_SECONDS_MOST}, not ${text}`);
  return seconds;
}

function givenGateKey(options: Options): Keypair | null {
  try {
    return gateKey({ LANE_GATE_KEY_FILE: options.variable("LANE_GATE_KEY_FILE"), LANE_GATE_KEY: options.variable("LANE_GATE_KEY") });
  } catch (error) {
    throw new Error(`${GATE_KEY} can't be used: ${(error as Error).message}`);
  }
}

function lendingOf(options: Options, letIn: LetIn | null): LendingSettings | null {
  const seconds = gateSeconds(options);
  const key = givenGateKey(options);
  if (!key) return null;
  if (!letIn) throw new Error(`${GATE_KEY} says which wallets may lend to operators' machines, and neither LANE_OPERATORS nor LANE_INVITE_KEY lets any in`);
  return { key, everyMs: seconds * SECOND_MS, first: letIn.keys };
}

function longestAnswers(options: Options): number | null {
  const text = options.variable("LANE_MAX_POSITIONS");
  if (text === undefined) return null;
  const words = Number(text);
  if (!Number.isInteger(words) || words < 1 || words > LONGEST_ANSWERS) throw new Error(`LANE_MAX_POSITIONS is how many words one block's answers may hold, a whole number up to ${LONGEST_ANSWERS}, not ${text}`);
  return words;
}

function oldestTaken(options: Options): string | null {
  const text = options.variable("LANE_OLDEST_VERSION");
  if (text === undefined) return null;
  if (!OLDEST.test(text)) throw new Error(`LANE_OLDEST_VERSION is the oldest neuron-node that gets work and the day that starts, such as "0.2.0 from 2027-01-15", not ${text}`);
  return text;
}

function modelsRun(options: Options): string[] | null {
  const text = options.variable("LANE_MODELS");
  if (text === undefined) return null;
  if (text.trim() === "none") return [];
  const listed = text.split(",").map((address) => address.trim()).filter(Boolean);
  return listed.map((address) => {
    try {
      return new PublicKey(address).toBase58();
    } catch {
      throw new Error(`LANE_MODELS is the addresses of the models added since genesis that the node runs, with commas between them, and ${address} isn't one`);
    }
  });
}

function biggerModelsFrom(options: Options): BiggerModels | null {
  const from = options.variable("LANE_BIGGER_MODELS_FROM");
  if (options.variable("LANE_BIGGER_MODELS") !== "1") {
    if (from !== undefined) throw new Error("LANE_BIGGER_MODELS_FROM says when bigger models start: set LANE_BIGGER_MODELS=1 as well");
    return null;
  }
  if (from === undefined) return { from: null };
  const slot = SLOT.test(from) ? Number(from) : NaN;
  if (!Number.isSafeInteger(slot) || slot < 1) throw new Error(`LANE_BIGGER_MODELS_FROM is the block bigger models start at, a whole number of 1 or more, not ${from}`);
  return { from: slot };
}

function writesHere(options: Options, letIn: LetIn | null): boolean {
  const writeHere = options.variable("LANE_WRITE_HERE") !== "0";
  if (!writeHere && !letIn) throw new Error("LANE_WRITE_HERE=0 leaves every answer to operators' machines, and neither LANE_OPERATORS nor LANE_INVITE_KEY lets any in");
  return writeHere;
}

export function laneAndLending(options: Options, site: string): { lane: LaneSettings | null; lending: LendingSettings | null } {
  const letIn = machinesLetIn(options);
  const from = laneSlot(options.variable("LANE_FROM_SLOT"));
  const lending = lendingOf(options, letIn);
  const maxPositions = longestAnswers(options);
  const writeHere = writesHere(options, letIn);
  const oldest = oldestTaken(options);
  const models = modelsRun(options);
  const biggerModels = biggerModelsFrom(options);
  if (!options.isOn("lane", "MODEL_LANE")) return { lane: null, lending };
  const outside = letIn && { ...letIn, writeHere, gateKey: lending ? lending.key.publicKey.toBase58() : null, site: lending ? site : null };
  return { lane: { gpu: options.variable("LANE_GPU") === "1", authority: addressIn(options, "LANE_AUTHORITY"), from, maxPositions, oldest, models, biggerModels, outside }, lending };
}
