import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import fs from "node:fs";
import { Pages } from "./posting.ts";
import { PROGRAM_ID } from "./program.ts";

export type PagesSettings = { url: string | undefined; key: string | undefined; id: number; program: string | undefined; log: string | null; priority: number };

export function loadKey(value: string): Keypair {
  const text = value.trim().startsWith("[") ? value : fs.readFileSync(value, "utf8");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(text)));
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "(an address that isn't a URL)";
  }
}

export function openPages({ file, url, key, id, program, log, priority, say = (line) => console.error(line) }: PagesSettings & { file: string; say?: (line: string) => void }): Pages {
  if (!url || !key) throw new Error("PAGES_RPC_URL and the recorder's key (PAGES_KEY or PAGES_KEYPAIR) have to be set");
  const pages = new Pages({
    file,
    connection: new Connection(url, "confirmed"),
    recorder: loadKey(key),
    id,
    programId: new PublicKey(program || PROGRAM_ID.toBase58()),
    log,
    priority,
    say,
  });
  say(`the story's pages go to record ${pages.record.toBase58()} on ${hostOf(url)}, signed by ${pages.recorder.publicKey.toBase58()}`);
  return pages.start();
}
