import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { ed25519 } from "@noble/curves/ed25519";
import { Keypair } from "@solana/web3.js";
import { sendLog } from "../../http/index.ts";

type Ending = Pick<TestContext, "after">;
type Served = { file: string; asked: (string | undefined)[]; url: string };
type Ran = { code: number | string | null | undefined; said: string };

export function folder(t: Ending): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "backup-program-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function reader(): { wallet: string; sign: (text: string) => string } {
  const key = Keypair.generate();
  const sign = (text: string): string => Buffer.from(ed25519.sign(Buffer.from(text), key.secretKey.slice(0, 32))).toString("base64");
  return { wallet: key.publicKey.toBase58(), sign };
}

const listening = (server: http.Server): Promise<string> => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

export async function serveLog(t: Ending, { file, name, info = {} }: { file: string; name: string; info?: object }): Promise<Served> {
  const served: Served = { file, asked: [], url: "" };
  const server = http.createServer((req, res) => {
    if (req.url === "/rpc/info") return void res.end(JSON.stringify(info));
    served.asked.push(req.url);
    sendLog(req, res, { file: served.file, name, none: "none here", allowed: () => true });
  });
  served.url = await listening(server);
  t.after(() => server.close());
  return served;
}

export async function downUrl(): Promise<string> {
  const server = http.createServer();
  const url = await listening(server);
  await new Promise((resolve) => server.close(resolve));
  return url;
}

export function backup(script: string, args: readonly string[]): Promise<Ran> {
  return new Promise((resolve) => {
    execFile(process.execPath, [path.join(import.meta.dirname, "..", script), ...args], { timeout: 20_000 }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, said: stdout + stderr }));
  });
}
