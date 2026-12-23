import { expect } from "chai";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { BatchStore, PendingPayment } from "../../packages/agent-plugin/src/store";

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

describe("plugin store: the payments journal", () => {
  let root: string;
  let store: BatchStore;
  const file = (...parts: string[]) => join(root, "bot", ...parts);

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "neuron-store-"));
    store = new BatchStore(root);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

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
