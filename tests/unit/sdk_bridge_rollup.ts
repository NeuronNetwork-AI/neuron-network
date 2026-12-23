import { BN } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import { getAccountProof, getProofSnapshots, settledCheckpoints } from "../../packages/sdk/src/bridge";
import { FakeRpc, Reply, fakeRpc } from "./sdk_rpc_fake";

const k = (n: number) => new PublicKey(Buffer.alloc(32, n));

const checkpoint = (slot: number, postedAt: number, invalidated = false) => ({
  slot: new BN(slot),
  stateRoot: Array(32).fill(slot),
  postedAt: new BN(postedAt),
  invalidated,
});
const state = (recent: ReturnType<typeof checkpoint>[], paused = false) =>
  ({ paused, challengePeriod: new BN(60), recent }) as any;
const slots = (found: { slot: number }[]) => found.map((c) => c.slot);

describe("which checkpoints a withdrawal can use (unit)", () => {
  it("takes one whose challenge window closes this very second", () => {
    expect(slots(settledCheckpoints(state([checkpoint(5, 1_000)]), 1_060))).to.deep.equal([5]);
  });

  it("leaves out one a second short of its window", () => {
    expect(settledCheckpoints(state([checkpoint(5, 1_000)]), 1_059)).to.deep.equal([]);
  });

  it("leaves out invalidated and never-posted entries, newest first among the rest", () => {
    const recent = [checkpoint(10, 100), checkpoint(30, 100), checkpoint(40, 100, true), checkpoint(0, 0), checkpoint(20, 100)];

    expect(slots(settledCheckpoints(state(recent), 1_000))).to.deep.equal([30, 20, 10]);
  });

  it("offers nothing while settlement is paused", () => {
    expect(settledCheckpoints(state([checkpoint(5, 1_000)], true), 9_000)).to.deep.equal([]);
  });
});

describe("asking the rollup node for proofs (unit)", () => {
  let rpc: FakeRpc;
  let reply: Reply;

  before(async () => {
    rpc = await fakeRpc(() => reply);
  });
  after(() => rpc.close());
  beforeEach(() => {
    rpc.calls.length = 0;
  });

  const proofReply = (): Reply => ({
    result: {
      slot: 12,
      stateRoot: "aa".repeat(32),
      leaf: "bb".repeat(32),
      leafIndex: 1,
      leafCount: 3,
      proof: ["cc".repeat(32)],
      account: { lamports: 5, owner: k(4).toBase58(), executable: false, data: ["AQID", "base64"] },
    },
  });

  it("turns the node's hex and base64 into bytes", async () => {
    reply = proofReply();

    const proof = await getAccountProof(rpc.url, k(1));

    expect(proof.stateRoot.equals(Buffer.alloc(32, 0xaa))).to.equal(true);
    expect(proof.proof[0].equals(Buffer.alloc(32, 0xcc))).to.equal(true);
    expect([...proof.account.data]).to.deep.equal([1, 2, 3]);
    expect(proof.account.owner.toBase58()).to.equal(k(4).toBase58());
  });

  it("asks for the newest snapshot when no slot is named", async () => {
    reply = proofReply();

    await getAccountProof(rpc.url, k(1));

    expect(rpc.calls).to.deep.equal([{ method: "getAccountProof", params: [k(1).toBase58(), {}] }]);
  });

  it("asks for slot zero when slot zero is named", async () => {
    reply = proofReply();

    await getAccountProof(rpc.url, k(1), 0);

    expect(rpc.calls[0].params[1]).to.deep.equal({ slot: 0 });
  });

  it("passes on the node's error with the method that failed", async () => {
    reply = { error: { code: -32602, message: "no snapshot for slot 3" } };

    const failure = await getAccountProof(rpc.url, k(1), 3).catch((e) => e.message);

    expect(failure).to.equal("getAccountProof: no snapshot for slot 3");
  });

  it("lists the slots the node can prove against", async () => {
    reply = { result: [{ slot: 8, stateRoot: "0f".repeat(32) }] };

    const snapshots = await getProofSnapshots(rpc.url);

    expect(snapshots).to.deep.equal([{ slot: 8, stateRoot: Buffer.alloc(32, 0x0f) }]);
  });
});
