import { expect } from "chai";
import { callKey, modelReceipt, paymentReceipt, plainValue, toolReceipt } from "../../packages/agent-plugin/src/receipts";
import { ModelAfterPayload, ToolAfterPayload } from "../../packages/agent-plugin/src/types";

const SALT = Buffer.alloc(32, 7);
const OTHER_SALT = Buffer.alloc(32, 8);
const AGENT = "cd".repeat(32);
const NOW = 1_700_000_000_000;

const modelCall = (over: Partial<ModelAfterPayload> = {}): ModelAfterPayload => ({
  agentId: "a",
  sessionId: "session-9",
  turnIndex: 2,
  messages: [{ role: "user", content: "my PIN is 4471" }],
  callId: "call-1",
  provider: "openrouter",
  modelId: "qwen",
  output: "Porter",
  completedAt: "2024-01-01T00:00:10.000Z",
  ...over,
});

const toolCall = (over: Partial<ToolAfterPayload> = {}): ToolAfterPayload => ({
  agentId: "a",
  sessionId: "s",
  toolName: "web_search",
  toolCallId: "tool-1",
  args: { q: "flights" },
  result: { hits: 3 },
  durationMs: 120,
  ok: true,
  ...over,
});

describe("plugin receipts: values that are not plain JSON", () => {
  it("turns a missing value into null", () => {
    expect(plainValue(undefined)).to.equal(null);
  });

  it("writes a bigint and a date as text and leaves a function out", () => {
    const odd = { big: BigInt("12345678901234567890"), at: new Date("2024-01-01T00:00:00Z"), run: () => 1 };

    expect(plainValue(odd)).to.deep.equal({ big: "12345678901234567890", at: "2024-01-01T00:00:00.000Z" });
  });

  it("marks a value that refers to itself as unhashable instead of throwing", () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;

    expect(plainValue(loop)).to.deep.equal({ unhashable: "[object Object]" });
  });
});

describe("plugin receipts: recognising the same tool call", () => {
  it("gives the same key when the arguments arrive in another order", () => {
    expect(callKey("web_search", { q: "x", n: 1 })).to.equal(callKey("web_search", { n: 1, q: "x" }));
  });

  it("gives another key when an argument or the tool differs", () => {
    const key = callKey("web_search", { q: "x" });

    expect(callKey("web_search", { q: "y" })).to.not.equal(key);
    expect(callKey("book_flight", { q: "x" })).to.not.equal(key);
  });
});

describe("plugin receipts: model calls", () => {
  it("names an unreported provider and model unknown and builds a call id from the session", () => {
    const bare = modelCall({ provider: undefined, modelId: undefined, callId: undefined, completedAt: "1970-01-01T00:00:01.000Z" });

    const receipt = modelReceipt(bare, AGENT, NOW, SALT);

    expect([receipt.provider, receipt.model, receipt.callId]).to.deep.equal(["unknown", "unknown", "session-9:2:1000"]);
  });

  it("works out the start time from the duration when none is reported", () => {
    const receipt = modelReceipt(modelCall({ durationMs: 2500 }), AGENT, NOW, SALT);

    expect([receipt.startedAt, receipt.completedAt]).to.deep.equal([1704067207500, 1704067210000]);
  });

  it("uses the current time when the reported times are not dates", () => {
    const receipt = modelReceipt(modelCall({ startedAt: "soon", completedAt: "later" }), AGENT, NOW, SALT);

    expect([receipt.startedAt, receipt.completedAt]).to.deep.equal([NOW, NOW]);
  });

  it("records token counts that are not numbers as zero and leaves bad cache counts out", () => {
    const usage = { input: NaN, output: "7" as unknown as number, cacheRead: Infinity, cacheWrite: 5 };

    const receipt = modelReceipt(modelCall({ usage }), AGENT, NOW, SALT);

    expect(receipt.usage).to.deep.equal({ input: 0, output: 0, cacheWrite: 5 });
  });

  it("commits to the prompt and output without carrying either", () => {
    const published = JSON.stringify(modelReceipt(modelCall(), AGENT, NOW, SALT));

    expect(published).to.include('"model":"qwen"');
    expect(published).to.not.include("4471");
    expect(published).to.not.include("Porter");
  });

  it("gives the same output a different hash under another salt", () => {
    const first = modelReceipt(modelCall(), AGENT, NOW, SALT);
    const second = modelReceipt(modelCall(), AGENT, NOW, OTHER_SALT);

    expect(first.outputHash).to.match(/^[0-9a-f]{64}$/);
    expect(second.outputHash).to.not.equal(first.outputHash);
  });
});

describe("plugin receipts: tool calls and payments", () => {
  it("rounds the duration when working out when the tool started", () => {
    const receipt = toolReceipt(toolCall({ durationMs: 119.6 }), AGENT, NOW, SALT);

    expect(receipt.startedAt).to.equal(1_699_999_999_880);
  });

  it("never starts a tool call after it finished when the duration is negative or not a number", () => {
    const negative = toolReceipt(toolCall({ durationMs: -500 }), AGENT, NOW, SALT);
    const unreadable = toolReceipt(toolCall({ durationMs: NaN }), AGENT, NOW, SALT);

    expect([negative.startedAt, unreadable.startedAt]).to.deep.equal([NOW, NOW]);
  });

  it("writes the largest token amount as exact text", () => {
    const receipt = paymentReceipt(toolCall(), AGENT, NOW, SALT, BigInt("18446744073709551615"), "mint", "destination");

    expect(receipt.amount).to.equal("18446744073709551615");
  });
});
