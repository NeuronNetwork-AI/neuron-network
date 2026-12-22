import { expect } from "chai";
import {
  BatchFile,
  ModelCallReceipt,
  ToolCallReceipt,
  batchFromFile,
  buildBatch,
  checkReceiptProof,
  nextChain,
  proveReceipt,
  publishableBatch,
  receiptLeaf,
  receiptsGenesisChain,
  replayChain,
} from "../../sdk/src/receipts";

const k = (n: number) => Buffer.alloc(32, n);

const tool = (): ToolCallReceipt => ({
  v: 1,
  kind: "tool",
  agentId: "ab",
  callId: "c1",
  tool: "search",
  argsHash: "11",
  resultHash: "22",
  ok: true,
  startedAt: 1_700_000_001_900,
  completedAt: 1_700_000_002_500,
});

const model = (): ModelCallReceipt => ({
  v: 1,
  kind: "model",
  agentId: "ab",
  callId: "c2",
  provider: "p",
  model: "m",
  requestHash: "33",
  outputHash: "44",
  startedAt: 1_700_000_000_100,
  completedAt: 1_700_000_009_999,
});

const ROOT = "536f37670aec6546a2cfe06361bee0c93bd200840266e0552e189e5f6a7b27d4";
const DATA_HASH = "5e69958af1fe644f645b7b61c948df884af6bea674e368c5e3f318b0f9f001d3";

const batchFile = (over: Partial<BatchFile> = {}): BatchFile => ({
  version: 1,
  agent: "porter",
  agentId: "ab",
  log: "log",
  batchIndex: 0,
  signature: "sig",
  root: ROOT,
  leafCount: 2,
  firstAt: 1_700_000_000,
  lastAt: 1_700_000_009,
  dataHash: DATA_HASH,
  receipts: [tool(), model()],
  salts: ["aa", "bb"],
  payments: {},
  ...over,
});

describe("receipt batches (unit)", () => {
  it("makes a leaf from the 0x00 prefix and the receipt's sorted JSON", () => {
    expect(receiptLeaf(tool()).toString("hex")).to.equal("23364ea1eefd6ca0a87be53a08b03687d632cedd1cb8f5529adc1a79d47eedcf");
  });

  it("commits to the receipts' root and to the exact published bytes", () => {
    const batch = buildBatch([tool(), model()]);

    expect(batch.root.toString("hex")).to.equal(ROOT);
    expect(batch.dataHash.toString("hex")).to.equal(DATA_HASH);
    expect(batch.leafCount).to.equal(2);
  });

  it("covers the earliest start and the latest finish in whole seconds, whatever the order", () => {
    const batch = buildBatch([tool(), model()]);

    expect([batch.firstAt, batch.lastAt]).to.deep.equal([1_700_000_000, 1_700_000_009]);
  });

  it("refuses an empty batch", () => {
    expect(() => buildBatch([])).to.throw("no receipts");
  });

  it("publishes the receipts and nothing private from the batch file", () => {
    const published = publishableBatch(batchFile({ salts: ["secret-salt", "other"] }));

    expect(published).to.include('"callId":"c1"');
    expect(published).to.not.include("secret-salt");
  });

  it("proves a receipt out of its batch", () => {
    const proof = proveReceipt(buildBatch([tool(), model()]), 4, 1);

    expect(proof.receipt).to.deep.equal(model());
    expect(checkReceiptProof(proof)).to.equal(true);
  });

  it("refuses a proof whose receipt was edited afterwards", () => {
    const proof = proveReceipt(buildBatch([tool(), model()]), 0, 0);

    expect(checkReceiptProof({ ...proof, receipt: { ...tool(), ok: false } })).to.equal(false);
  });

  it("refuses to prove a place the batch does not have", () => {
    expect(() => proveReceipt(buildBatch([tool()]), 0, 1)).to.throw("index out of range");
  });
});

describe("reading a batch file back (unit)", () => {
  it("rebuilds the batch its header describes", () => {
    expect(batchFromFile(batchFile()).leaves).to.have.length(2);
  });

  it("refuses a file whose receipts were edited", () => {
    const file = batchFile({ receipts: [tool(), { ...model(), model: "other" }] });

    expect(() => batchFromFile(file)).to.throw("root does not match");
  });

  it("refuses a file that claims another data hash", () => {
    expect(() => batchFromFile(batchFile({ dataHash: "00".repeat(32) }))).to.throw("dataHash does not match");
  });

  it("refuses a file that claims another number of receipts", () => {
    expect(() => batchFromFile(batchFile({ leafCount: 3 }))).to.throw("leafCount does not match");
  });
});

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
