import fs from "node:fs";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { pq } from "../../../packages/model-client/index.cjs";

const OWNER_ONLY = 0o700;

export function openKeys(work: string): string {
  const dir = path.join(work, "keys");
  fs.mkdirSync(dir, { recursive: true, mode: OWNER_ONLY });
  if (process.platform !== "win32") fs.chmodSync(dir, OWNER_ONLY);
  return dir;
}

export function keypairIn(file: string): Keypair {
  if (!fs.existsSync(file)) pq.createSecretFile(file, JSON.stringify([...Keypair.generate().secretKey]));
  try {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(pq.readSecretFile(file))));
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    throw new Error(`${file} is not a readable keypair file${code ? `: ${code}` : ""}`);
  }
}
