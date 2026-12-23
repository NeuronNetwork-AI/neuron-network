import { utils } from "@coral-xyz/anchor";
import { Keypair } from "@solana/web3.js";
import { writeFileSync } from "fs";
import { createServer, Server } from "http";
import { AddressInfo } from "net";
import { join } from "path";
import { text } from "stream/consumers";
import { buildBatch } from "../../packages/sdk/src";
import { AgentChain } from "../../packages/agent-plugin/src/chain";

export type Status = null | { confirmationStatus: string; err: unknown };

export class FakeRpc {
  calls: string[] = [];
  statuses: Status[] = [{ confirmationStatus: "confirmed", err: null }];
  blockHeight = 10;
  lastValidBlockHeight = 100;
  rejection: string[] | null = null;
  dropSend = false;
  account: unknown = null;
  private server!: Server;

  async listen(): Promise<string> {
    this.server = createServer(async (req, res) => {
      const { id, method } = JSON.parse(await text(req));
      this.calls.push(method);
      const reply = method === "sendTransaction" ? this.sendReply() : { result: this.result(method) };
      if (!reply) return req.socket.destroy();
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ jsonrpc: "2.0", id, ...reply }));
    });
    await new Promise<void>((done) => this.server.listen(0, "127.0.0.1", done));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  close() {
    this.server.closeAllConnections();
    this.server.close();
  }

  private sendReply() {
    if (this.dropSend) return null;
    if (!this.rejection) return { result: this.result("sendTransaction") };
    return { error: { code: -32002, message: "Transaction simulation failed", data: { logs: this.rejection, err: "x" } } };
  }

  private result(method: string): unknown {
    const context = { slot: 1 };
    if (method === "getLatestBlockhash") return { context, value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: this.lastValidBlockHeight } };
    if (method === "sendTransaction") return utils.bytes.bs58.encode(Buffer.alloc(64, 1));
    if (method === "getBlockHeight") return this.blockHeight;
    if (method === "getAccountInfo") return { context, value: this.account };
    const status = this.statuses.length > 1 ? this.statuses.shift()! : this.statuses[0];
    return { context, value: [status && { slot: 1, confirmations: 1, ...status }] };
  }
}

export const agentChain = (dir: string, rpcUrl: string, confirmTimeoutMs: number) => {
  const key = join(dir, "key.json");
  writeFileSync(key, JSON.stringify(Array.from(Keypair.generate().secretKey)));
  const agent = { owner: Keypair.generate().publicKey.toBase58(), sessionKeypair: key };
  return new AgentChain("bot", { rpcUrl, feePayerKeypair: key, agents: { bot: agent }, confirmTimeoutMs }, agent);
};

const batch = buildBatch([
  { v: 1, kind: "model", agentId: "cd".repeat(32), callId: "m1", provider: "p", model: "m", requestHash: "00", outputHash: "11", startedAt: 1, completedAt: 2 },
]);
export const failedWith = (custom: number): Status => ({ confirmationStatus: "confirmed", err: { InstructionError: [0, { Custom: custom }] } });

export const postTo = async (chain: AgentChain) => {
  const outcome = await chain.postBatch(batch, 0);
  return { status: outcome.status, code: "code" in outcome ? outcome.code : undefined, outcome };
};
