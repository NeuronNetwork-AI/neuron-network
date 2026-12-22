import { BN } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import { bridgeProgram, settlementProgram } from "../../sdk/src/accounts";
import { finalizeWithdrawalInstructions } from "../../sdk/src/bridge";
import { failsUntilFixed } from "../fails-until-fixed.cjs";
import { FakeRpc, Reply, accountReply, fakeRpc } from "./sdk_rpc_fake";

const k = (n: number) => new PublicKey(Buffer.alloc(32, n));
const BRIDGE = "3a9bnLetTB5TRzRmLW3c6tcKQ6Qcb9cU73BhaS4Qc4ji";
const WITHDRAWAL = "5dPRb5FkigyFthLNQohRjdHVg7SLs3VtowfJJLkAKow6";
const LEAF = "adfcd7c4a23e290141f56e42494a1a40d8721fe7f0ad7ed85b4d7f32e0eb3c2c";
const ROOT = "4e6db207e33277f1dbc29dc8f8392ead74cf71ed92c5a2ba536f40743fb063e4";

interface Checkpoint {
  slot: number;
  root: string;
}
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

const ZEROS = Array(32).fill(0);

const withdrawalAccount = (bridge: ReturnType<typeof bridgeProgram>) =>
  bridge.coder.accounts.encode("withdrawal", {
    index: new BN(1),
    sender: k(1),
    recipient: k(2),
    mint: k(3),
    amount: new BN(5_000_000),
    slot: new BN(100),
    bump: 255,
  });

const recorded = (checkpoint?: Checkpoint) => ({
  slot: new BN(checkpoint?.slot ?? 0),
  blockhash: ZEROS,
  stateRoot: [...Buffer.from(checkpoint?.root ?? "00".repeat(32), "hex")],
  postedAt: new BN(checkpoint ? 1_000 : 0),
  invalidated: false,
});

const settlementAccount = (settle: ReturnType<typeof settlementProgram>, checkpoints: Checkpoint[]) =>
  settle.coder.accounts.encode("rollupState", {
    admin: k(1),
    sequencer: k(1),
    chainId: new BN(7),
    genesisBlockhash: ZEROS,
    latestSlot: new BN(120),
    latestBlockhash: ZEROS,
    latestStateRoot: ZEROS,
    checkpointCount: new BN(checkpoints.length),
    chain: ZEROS,
    lastPostedAt: new BN(1_000),
    paused: false,
    recent: Array.from({ length: 8 }, (_, i) => recorded(checkpoints[i])),
    bump: 255,
    challengePeriod: new BN(60),
    pendingAdmin: PublicKey.default,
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
