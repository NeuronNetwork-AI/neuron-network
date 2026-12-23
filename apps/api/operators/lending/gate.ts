import { ed25519 } from "@noble/curves/ed25519";
import { Keypair } from "@solana/web3.js";
import fs from "node:fs";

export const GATE_HEADING = "Neuron Network: the gate says which wallets may lend";
const VERSION = 1;
const NOT_A_KEYPAIR = "The gate key isn't a keypair's JSON, a list of 64 numbers";

export function signedGate({ key, chain, passing, at }: { key: Keypair; chain: string; passing: string[]; at: number }) {
  const body = `${GATE_HEADING}\n${JSON.stringify({ v: VERSION, genesis: chain, at, call: { passing } })}`;
  const signature = Buffer.from(ed25519.sign(Buffer.from(body), key.secretKey.slice(0, 32))).toString("base64");
  return { body, signature, key: key.publicKey.toBase58() };
}

type GateSettings = { LANE_GATE_KEY_FILE?: string | undefined; LANE_GATE_KEY?: string | undefined };

function keypairNumbers(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(NOT_A_KEYPAIR);
  }
}

export function gateKey(env: GateSettings, readFile = (file: string) => fs.readFileSync(file, "utf8")): Keypair | null {
  if (env.LANE_GATE_KEY_FILE && env.LANE_GATE_KEY) throw new Error("Set LANE_GATE_KEY_FILE or LANE_GATE_KEY, not both");
  const text = env.LANE_GATE_KEY_FILE ? readFile(env.LANE_GATE_KEY_FILE) : env.LANE_GATE_KEY;
  if (!text) return null;
  const numbers = keypairNumbers(text);
  if (!Array.isArray(numbers) || numbers.length !== 64) throw new Error(NOT_A_KEYPAIR);
  return Keypair.fromSecretKey(Uint8Array.from(numbers as number[]));
}
