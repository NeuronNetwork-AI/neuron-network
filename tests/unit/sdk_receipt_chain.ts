import { expect } from "chai";
import { nextChain, receiptsGenesisChain, replayChain } from "../../packages/sdk/src/receipts";

const k = (n: number) => Buffer.alloc(32, n);

describe("the receipt log's hash chain (unit)", () => {
  const header = (root: number, data: number, leafCount: number, firstAt: number, lastAt: number) => ({
    root: k(root),
    dataHash: k(data),
    leafCount,
    firstAt,
    lastAt,
  });

  it("folds in every header field in the program's order and width", () => {
    const next = nextChain(k(1), 2, header(3, 4, 5, 1_700_000_000, 1_700_000_060));

    expect(next.toString("hex")).to.equal("8e6cc1d65a532f2d8d51850a5ef3d10e5e550987fec425ad989c7b88d71b4319");
  });

  it("starts from the log, owner, agent and creation slot", () => {
    const genesis = receiptsGenesisChain(k(1), k(2), k(3), 500);

    expect(genesis.toString("hex")).to.equal("95ee614c0a56a3b32ab108a59ce64f2c7cb3a0fd66fc4b941310a7a47f197507");
  });

  it("replays batches in order, numbering them from zero", () => {
    const end = replayChain([header(3, 4, 1, 10, 20), header(5, 6, 2, 30, 40)], k(9));

    expect(end.toString("hex")).to.equal("75b790172bf5f0f523c79c2867bda74a0f80464094456fbe96f45190d3c9ef7a");
  });

  it("stays at the genesis value for a log with no batches", () => {
    expect(replayChain([], k(9)).equals(k(9))).to.equal(true);
  });
});
