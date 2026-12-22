import { expect } from "chai";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "fs";
import { homedir, tmpdir } from "os";
import { join } from "path";
import { BatchFile } from "../../sdk/src";
import { BatchStore, PendingPayment } from "../../plugins/agent/src/store";

const batch = (batchIndex: number, root = "aa"): BatchFile => ({
  version: 1,
  agent: "bot",
  agentId: "cd".repeat(32),
  log: "11111111111111111111111111111111",
  batchIndex,
  signature: "sig",
  root,
  leafCount: 0,
  firstAt: 1,
  lastAt: 1,
  dataHash: "bb",
  receipts: [],
  salts: [],
  payments: {},
});

const payment = (signature: string): PendingPayment => ({
  signature,
  lastValidBlockHeight: 100,
  salt: "00",
  createdAt: 1,
  receipt: {
    v: 1,
    kind: "payment",
    agentId: "cd".repeat(32),
    callId: "c1",
    tool: "web_search",
    argsHash: "22",
    amount: "20000",
    mint: "mint",
    destination: "destination",
    startedAt: 1,
    completedAt: 1,
  },
});

describe("plugin store", () => {
  let root: string;
  let store: BatchStore;
  const file = (...parts: string[]) => join(root, "bot", ...parts);

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "neuron-store-"));
    store = new BatchStore(root);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("expands a folder that starts with the home shorthand", () => {
    expect(new BatchStore("~/neuron-receipts").dir).to.equal(join(homedir(), "neuron-receipts"));
  });

  it("keeps an agent id with slashes inside its own folder", () => {
    expect(store.agentDir("../other/bot")).to.equal(join(root, "..%2Fother%2Fbot"));
  });

  it("has no batches and no payments before anything was written", async () => {
    expect(await store.list("bot")).to.deep.equal([]);
    expect(await store.pendingPayments("bot")).to.deep.equal([]);
  });

  it("accepts the same batch written twice", async () => {
    await store.write(batch(3));

    await store.write(batch(3));

    expect(readdirSync(file()).sort()).to.deep.equal(["00000003.json", "00000003.receipts.json"]);
  });

  it("finishes a batch whose publishable file never got written", async () => {
    await store.write(batch(3));
    rmSync(file("00000003.receipts.json"));

    await store.write(batch(3));

    expect(readFileSync(file("00000003.receipts.json"), "utf8")).to.equal("[]");
  });

  it("keeps the first record and saves a conflict file when another batch claims its number", async () => {
    await store.write(batch(3, "aa"));

    const refused = await store.write(batch(3, "ff")).then(
      () => "written",
      (e: Error) => e.message
    );

    expect(refused).to.include("already holds a different batch");
    expect((await store.read("bot", 3)).root).to.equal("aa");
    const conflict = readdirSync(file()).find((n) => /^00000003\.conflict-\d+\.json$/.test(n))!;
    expect(JSON.parse(readFileSync(file(conflict), "utf8")).root).to.equal("ff");
  });

  it("never writes over a batch record that was cut off", async () => {
    mkdirSync(file(), { recursive: true });
    writeFileSync(file("00000003.json"), '{"version":1,"ro');

    const outcome = await store.write(batch(3)).then(
      () => "written",
      () => "refused"
    );

    expect(outcome).to.equal("refused");
    expect(readFileSync(file("00000003.json"), "utf8")).to.equal('{"version":1,"ro');
  });

  it("lists posted batches oldest first and leaves out the other files", async () => {
    await store.write(batch(10));
    await store.write(batch(2));
    await store.writePending("bot", []);
    writeFileSync(file("00000001.conflict-5.json"), "{}");

    const listed = await store.list("bot");

    expect(listed.map((b) => b.batchIndex)).to.deep.equal([2, 10]);
  });

  it("returns the payments it can read when one journal entry was cut off mid-line", async () => {
    await store.journalPayment("bot", payment("whole"));
    writeFileSync(file("payments", "cut.json"), '{"signature":"cut","lastValid');

    const pending = await store.pendingPayments("bot");

    expect(pending.map((p) => p.signature)).to.deep.equal(["whole"]);
    expect(readdirSync(file("payments")).sort()).to.deep.equal(["cut.json", "whole.json"]);
  });

  it("ignores files in the journal folder that are not entries", async () => {
    await store.journalPayment("bot", payment("whole"));
    writeFileSync(file("payments", "whole.json.bak"), JSON.stringify(payment("stale")));

    const pending = await store.pendingPayments("bot");

    expect(pending.map((p) => p.signature)).to.deep.equal(["whole"]);
  });

  it("drops a resolved payment and leaves the others", async () => {
    await store.journalPayment("bot", payment("one"));
    await store.journalPayment("bot", payment("two"));

    await store.resolvePayment("bot", "one");

    expect((await store.pendingPayments("bot")).map((p) => p.signature)).to.deep.equal(["two"]);
  });

  it("does not fail when a payment is resolved twice", async () => {
    await store.journalPayment("bot", payment("one"));
    await store.resolvePayment("bot", "one");

    await store.resolvePayment("bot", "one");

    expect(await store.pendingPayments("bot")).to.deep.equal([]);
  });
});
