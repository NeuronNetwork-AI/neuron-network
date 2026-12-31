import { expect } from "chai";
import { bridgeProgram, settlementProgram } from "../../packages/sdk/src/accounts";
import { finalizeWithdrawalInstructions } from "../../packages/sdk/src/bridge";
import { failsUntilFixed } from "../shared/fails-until-fixed";
import { Checkpoint, k, settlementAccount, withdrawalAccount } from "./sdk_bridge_accounts";
import { FakeRpc, Reply, accountReply, fakeRpc } from "./sdk_rpc_fake";

const BRIDGE = "3a9bnLetTB5TRzRmLW3c6tcKQ6Qcb9cU73BhaS4Qc4ji";
const WITHDRAWAL = "5dPRb5FkigyFthLNQohRjdHVg7SLs3VtowfJJLkAKow6";
const LEAF = "adfcd7c4a23e290141f56e42494a1a40d8721fe7f0ad7ed85b4d7f32e0eb3c2c";
const ROOT = "4e6db207e33277f1dbc29dc8f8392ead74cf71ed92c5a2ba536f40743fb063e4";

interface Scene {
  checkpoints: Checkpoint[];
  snapshots: number[];
  siblings: string[];
}
const scene = (over: Partial<Scene> = {}): Scene => ({
  checkpoints: [{ slot: 120, root: ROOT }],
  snapshots: [120],
  siblings: ["08".repeat(32), "09".repeat(32)],
  ...over,
});

describe("building a payout of a rollup withdrawal (unit)", () => {
  let rpc: FakeRpc;
  let now: Scene;
  let withdrawal: Buffer;
  let settlement: Buffer;

  const proofFor = (slot: number): Reply =>
    now.snapshots.includes(slot)
      ? {
          result: {
            slot,
            stateRoot: ROOT,
            leaf: LEAF,
            leafIndex: 1,
            leafCount: 3,
            proof: now.siblings,
            account: { lamports: 1_500_000, owner: BRIDGE, executable: false, data: ["", "base64"] },
          },
        }
      : { error: { code: -32602, message: "no snapshot" } };

  before(async () => {
    rpc = await fakeRpc(({ method, params }) => {
      if (method === "getAccountProof") return proofFor(params[1].slot);
      return params[0] === WITHDRAWAL ? accountReply(withdrawal, BRIDGE) : accountReply(settlement, BRIDGE);
    });
  });
  after(() => rpc.close());

  const payout = async (over: Partial<Scene> = {}) => {
    now = scene(over);
    const bridge = bridgeProgram(rpc.provider);
    const settle = settlementProgram(rpc.provider);
    withdrawal = await withdrawalAccount(bridge);
    settlement = await settlementAccount(settle, now.checkpoints);
    const chain = { bridge, settlement: settle, rollup: bridge, rollupRpcUrl: rpc.url };
    return finalizeWithdrawalInstructions({ ...chain, chainId: 7, index: 1, payer: k(6), now: 2_000 });
  };
  const failure = (over: Partial<Scene>) => payout(over).then(() => "paid", (e) => e.message as string);

  it("creates the recipient's token account and then finalizes against the settled slot", async () => {
    const built = await payout();

    expect(built.checkpointSlot).to.equal(120);
    expect(built.instructions.map((i) => i.programId.toBase58())).to.deep.equal([
      "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
      BRIDGE,
    ]);
  });

  it("falls back to an older settled slot when the node no longer has the newest one", async () => {
    const built = await payout({ checkpoints: [{ slot: 130, root: ROOT }, { slot: 110, root: ROOT }], snapshots: [110] });

    expect(built.checkpointSlot).to.equal(110);
  });

  it("skips a checkpoint whose settled root differs from the node's", async () => {
    const built = await payout({
      checkpoints: [{ slot: 130, root: "ee".repeat(32) }, { slot: 110, root: ROOT }],
      snapshots: [130, 110],
    });

    expect(built.checkpointSlot).to.equal(110);
  });

  it("refuses a proof from the node that doesn't lead to the settled root", async () => {
    const message = await failure({ siblings: ["08".repeat(32), "07".repeat(32)] });

    expect(message).to.equal("the rollup node's proof of withdrawal 1 at slot 120 doesn't verify");
  });

  it("does not use a checkpoint older than the withdrawal", async () => {
    const message = await failure({ checkpoints: [{ slot: 99, root: ROOT }], snapshots: [99] });

    expect(message).to.include("withdrawal 1 (rollup slot 100) isn't in a settled checkpoint yet");
    expect(message).to.include("challenge period 60s");
  });

  it("says the node could not prove the withdrawal, not that it is unsettled, when every proof request fails", failsUntilFixed("bridge.ts says the withdrawal isn't settled when the node only failed to prove it", async () => {
    const message = await failure({ snapshots: [] });

    expect(message).to.include("no snapshot");
  }));
});
