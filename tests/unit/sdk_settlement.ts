import { expect } from "chai";
import { nextSettlementChain, replaySettlementChain, rewindSettlementChain } from "../../packages/sdk/src/settlement";

const k = (n: number) => Buffer.alloc(32, n);
const checkpoint = (slot: number, hash: number, root: number) => ({ slot, blockhash: k(hash), stateRoot: k(root) });

describe("settlement checkpoint chain (unit)", () => {
  it("folds a checkpoint as domain, previous value, slot, blockhash and state root", () => {
    const next = nextSettlementChain(k(9), checkpoint(42, 1, 2));

    expect(next.toString("hex")).to.equal("e7f6b228429c69aad4282f92de73ce5d6e63353ab861e45f085812d4b475712f");
  });

  it("folds a rewind under its own domain so it can't pass for a checkpoint", () => {
    const next = rewindSettlementChain(k(9), checkpoint(42, 1, 2));

    expect(next.toString("hex")).to.equal("5324e889fe4acf56d1635d9903e84e54996d2c9a0b67a4318c59e24e1f15261b");
  });

  it("replays posted checkpoints and a rewind from 32 zero bytes", () => {
    const history = [checkpoint(10, 1, 2), checkpoint(20, 3, 4), { ...checkpoint(10, 1, 2), rewind: true }];

    const end = replaySettlementChain(history);

    expect(end.toString("hex")).to.equal("6813c6a8d379fff03237a600c334a13150f6c6d6ade4eff0a273800e36dcbbf7");
  });

  it("is 32 zero bytes before anything is posted", () => {
    expect(replaySettlementChain([]).equals(Buffer.alloc(32))).to.equal(true);
  });
});
