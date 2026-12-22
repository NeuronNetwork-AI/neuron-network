import { utils } from "@coral-xyz/anchor";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair } from "@solana/web3.js";
import { expect } from "chai";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { createServer, Server } from "http";
import { AddressInfo } from "net";
import { tmpdir } from "os";
import { join } from "path";
import { text } from "stream/consumers";
import { buildBatch } from "../../sdk/src";
import { AgentChain, AllowanceState } from "../../plugins/agent/src/chain";
import { failsUntilFixed } from "../fails-until-fixed.cjs";

type Status = null | { confirmationStatus: string; err: unknown };

class FakeRpc {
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

const batch = buildBatch([
  { v: 1, kind: "model", agentId: "cd".repeat(32), callId: "m1", provider: "p", model: "m", requestHash: "00", outputHash: "11", startedAt: 1, completedAt: 2 },
]);
const failedWith = (custom: number): Status => ({ confirmationStatus: "confirmed", err: { InstructionError: [0, { Custom: custom }] } });

describe("plugin chain", () => {
  let dir: string;
  let rpc: FakeRpc;
  let url: string;

  const chainAt = (rpcUrl: string, confirmTimeoutMs = 5_000) => {
    const key = join(dir, "key.json");
    writeFileSync(key, JSON.stringify(Array.from(Keypair.generate().secretKey)));
    const agent = { owner: Keypair.generate().publicKey.toBase58(), sessionKeypair: key };
    return new AgentChain("bot", { rpcUrl, feePayerKeypair: key, agents: { bot: agent }, confirmTimeoutMs }, agent);
  };
  const post = async (chain = chainAt(url)) => {
    const outcome = await chain.postBatch(batch, 0);
    return { status: outcome.status, code: "code" in outcome ? outcome.code : undefined, outcome };
  };

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "neuron-chain-"));
    rpc = new FakeRpc();
    url = await rpc.listen();
  });
  afterEach(() => {
    rpc.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("reports no allowance when the account does not exist", async () => {
    expect(await chainAt(url).fetchAllowance()).to.equal(null);
    expect(rpc.calls).to.deep.equal(["getAccountInfo"]);
  });

  it("fails an allowance read, rather than reporting none, when the RPC is down", async () => {
    const chain = chainAt(url);
    rpc.close();

    const outcome = await chain.fetchAllowance().then(
      (state) => `read ${state}`,
      () => "failed"
    );

    expect(outcome).to.equal("failed");
  });

  it("reports a network failure, without throwing, when posting while the RPC is down", async () => {
    const chain = chainAt(url);
    rpc.close();

    const { status, code } = await post(chain);

    expect([status, code]).to.deep.equal(["failed", "Network"]);
  });

  it("sends no payment when it cannot be journaled first", async () => {
    const mintData = Buffer.alloc(82);
    mintData[44] = 6;
    mintData[45] = 1;
    rpc.account = { data: [mintData.toString("base64"), "base64"], owner: TOKEN_PROGRAM_ID.toBase58(), lamports: 1, executable: false, rentEpoch: 0 };
    const state = { mint: Keypair.generate().publicKey, vault: Keypair.generate().publicKey, restrictPayees: false } as unknown as AllowanceState;
    const journal = () => Promise.reject(new Error("EACCES"));

    const outcome = await chainAt(url).spend(state, BigInt(5), Buffer.alloc(32), Keypair.generate().publicKey, journal);

    expect("code" in outcome ? outcome.code : outcome.status).to.equal("JournalFailed");
    expect(rpc.calls).to.include("getLatestBlockhash").and.not.include("sendTransaction");
  });

  it("confirms a transaction the cluster confirmed", async () => {
    expect((await post()).status).to.equal("confirmed");
    expect(rpc.calls).to.include("sendTransaction");
  });

  it("confirms a transaction that landed although the reply to sending it was lost", async () => {
    rpc.dropSend = true;

    expect((await post()).status).to.equal("confirmed");
  });

  for (const [log, code] of [
    ["Program log: Error: insufficient funds", "InsufficientTokenFunds"],
    ["Transfer: insufficient lamports 0, need 5", "FeePayerOutOfSol"],
    ["Blockhash not found", "BlockhashNotFound"],
    ["Program log: AnchorError occurred. Error Code: Paused. Error Number: 6000. Error Message: paused.", "Paused"],
  ]) {
    it(`reports ${code} when the RPC rejects the transaction before it is sent on`, async () => {
      rpc.rejection = [log];

      const result = await post();

      expect([result.status, result.code]).to.deep.equal(["failed", code]);
    });
  }

  it("reports a fee payer with no SOL when a landed transaction could not pay its fee", async () => {
    rpc.statuses = [{ confirmationStatus: "finalized", err: "InsufficientFundsForFee" }];

    const result = await post();

    expect([result.status, result.code]).to.deep.equal(["failed", "FeePayerOutOfSol"]);
  });

  it("reports the token program's error 1 as not enough money", async () => {
    rpc.statuses = [failedWith(1)];

    const result = await post();

    expect([result.status, result.code]).to.deep.equal(["failed", "InsufficientTokenFunds"]);
  });

  it("names a landed allowance error the way the guard expects it", failsUntilFixed("chain.ts names the pause 'paused' and guard.ts looks for 'Paused'", async () => {
    rpc.statuses = [failedWith(6000)];

    expect((await post()).code).to.equal("Paused");
  }));

  it("names a landed receipt log error from the receipts program", failsUntilFixed("chain.ts reads a receipt log error as the allowance program's", async () => {
    rpc.statuses = [failedWith(6005)];

    expect((await post()).code).to.equal("UnexpectedBatchIndex");
  }));

  it("reports an expired transaction as failed when it was never seen", async () => {
    rpc.statuses = [null];
    rpc.blockHeight = 101;

    const result = await post();

    expect([result.status, result.code]).to.deep.equal(["failed", "Expired"]);
  });

  it("looks once more before calling a transaction expired", async () => {
    rpc.statuses = [null, { confirmationStatus: "confirmed", err: null }];
    rpc.blockHeight = 101;

    expect((await post()).status).to.equal("confirmed");
  });

  it("leaves a merely processed transaction unknown, then settles it once confirmed", async () => {
    rpc.statuses = [{ confirmationStatus: "processed", err: null }];
    const { outcome } = await post(chainAt(url, 50));
    rpc.statuses = [{ confirmationStatus: "confirmed", err: null }];

    const settled = outcome.status === "unknown" ? (await outcome.settle).status : "not unknown";

    expect([outcome.status, settled]).to.deep.equal(["unknown", "confirmed"]);
  });
});
