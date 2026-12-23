import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair } from "@solana/web3.js";
import { expect } from "chai";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { AllowanceState } from "../../packages/agent-plugin/src/chain";
import { failsUntilFixed } from "../shared/fails-until-fixed";
import { FakeRpc, agentChain, failedWith, postTo } from "./plugin_chain_fake";

describe("plugin chain", () => {
  let dir: string;
  let rpc: FakeRpc;
  let url: string;

  const chainAt = (rpcUrl: string, confirmTimeoutMs = 5_000) => agentChain(dir, rpcUrl, confirmTimeoutMs);
  const post = (chain = chainAt(url)) => postTo(chain);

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
