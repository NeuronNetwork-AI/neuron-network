import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { TestContext } from "node:test";
import type { Step } from "../../private-question/ask/index.ts";
import { PrivateQuestionError } from "../../private-question/errors.ts";
import { Refused, Unreachable } from "../../private-question/post.ts";
import { accountsFor, MODEL, RULES, StandInService } from "../../private-question/tests/a-registry.ts";
import { LaneError, PrivateLane } from "../private/index.ts";
import type { Answered } from "../private/index.ts";
import { PrivateLaneConversation } from "../private/conversation.ts";

const FORWARDERS = ["https://one.test/", "https://two.test/"];
const SOLANA = ["https://rpc-one.test", "https://rpc-two.test"];
const OPTIONS = { site: "https://site.test", forwarders: FORWARDERS, solana: SOLANA, program: "list", rules: RULES };

const PROOF = { sent: new Uint8Array(1), answer: { words: new TextEncoder().encode("It may be heat."), ending: "turn" } } as unknown as Answered;
const words = (text: string): Step => ({ step: "words", text });
const answered: Step = { step: "answered", ...PROOF };

class ScriptedTalk {
  ended = false;
  readonly asked: string[] = [];
  readonly #steps: readonly (Step | Error)[];

  constructor(steps: readonly (Step | Error)[]) {
    this.#steps = steps;
  }

  async *ask(text: string, signal: AbortSignal): AsyncGenerator<Step> {
    this.asked.push(text);
    for (const step of this.#steps) {
      signal.throwIfAborted();
      if (step instanceof Error) throw step;
      yield step;
    }
  }

  end(): void {
    this.ended = true;
  }
}

const saying = (...steps: (Step | Error)[]) => new PrivateLaneConversation(new ScriptedTalk(steps));

async function solanaListing(t: TestContext, machines: number): Promise<string> {
  const service = new StandInService("", accountsFor(machines));
  const server = http.createServer(async (req, res) => {
    const { method, params } = JSON.parse(Buffer.concat(await req.toArray()).toString("utf8"));
    res.end(JSON.stringify({ result: await service.ask(method, params) }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("an answer comes in as it is written, and is handed over with its proof once two machines signed it", async () => {
  const heard: string[] = [];
  const conversation = saying({ step: "waiting", ahead: 1 }, words("It may "), words("be heat."), answered);

  const answer = await conversation.ask("What is this rash?", { onText: (text) => heard.push(text) });

  assert.deepEqual(heard, ["It may ", "be heat."]);
  assert.deepEqual(answer, { text: "It may be heat.", ended: "turn", proof: PROOF });
});

test("an app is told to clear what it showed when other machines start over", async () => {
  let shown = "";
  const conversation = saying(words("Half an"), { step: "starts-over" }, words("It may be heat."), answered);

  const { text } = await conversation.ask("Hi", { onText: (more) => (shown += more), onStartOver: () => (shown = "") });

  assert.equal(shown, text);
});

test("an answer that isn't proven, or doesn't come, is an error with a code and plain words", async () => {
  const endings = [
    [{ step: "not-proven", why: "wrong-signature" }, "not-proven", /Don't use what was shown/],
    [{ step: "no-answer", why: "machines-disagree" }, "no-answer", /didn't agree/],
    [{ step: "no-answer", why: "line-full" }, "no-answer", /Too many private questions/],
    [new PrivateQuestionError("question-too-long"), "question-too-long", /too long/],
    [new PrivateQuestionError("too-few-machines"), "no-machines", /Not enough approved machines/],
    [new PrivateQuestionError("services-disagree"), "list-unsure", /Nothing was sent/],
    [new PrivateQuestionError("damaged"), "refused", /changed, cut short/],
    [new Refused("closed", "Private questions aren't open here."), "refused", /aren't open here/],
    [new Unreachable("site.test can't be reached."), "site-unreachable", /site\.test/],
  ] as const;

  for (const [ending, code, message] of endings) await assert.rejects(saying(words("No"), ending as Step | Error).ask("Hi"), (e) => e instanceof LaneError && e.code === code && message.test(e.message), code);
});

test("a mistake in the app's own code, or stopping, comes back as it was", async () => {
  const mistake = new TypeError("the app's own");
  const stopping = new AbortController();
  const stop = () => stopping.abort();

  await assert.rejects(saying(words("Hi"), answered).ask("Hi", { onText: () => { throw mistake; } }), mistake);
  await assert.rejects(saying(words("Hi"), answered).ask("Hi", { onText: stop, signal: stopping.signal }), { name: "AbortError" });
});

test("ending a conversation forgets it on the device", () => {
  const talk = new ScriptedTalk([]);

  new PrivateLaneConversation(talk).end();

  assert.equal(talk.ended, true);
});

test("the kit refuses fewer than two forwarders, the site as its own, and one Solana service", () => {
  const refusals = [
    [{ forwarders: [] }, "refused"],
    [{ forwarders: ["https://one.test/a", "https://one.test/b"] }, "refused"],
    [{ forwarders: [...FORWARDERS, "https://site.test/forward"] }, "refused"],
    [{ solana: SOLANA.slice(0, 1) }, "list-unsure"],
  ] as const;

  for (const [changed, code] of refusals) assert.throws(() => new PrivateLane({ ...OPTIONS, ...changed }), { name: "LaneError", code }, JSON.stringify(changed));
  assert.ok(new PrivateLane(OPTIONS));
});

test("a conversation opens only for a model that approved machines hold, on a list two services agree on", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const [one, same, other] = await Promise.all([solanaListing(t, 9), solanaListing(t, 9), solanaListing(t, 3)]);
  const lane = new PrivateLane({ ...OPTIONS, solana: [one, same] });

  assert.ok(await lane.open(MODEL));
  await assert.rejects(lane.open("cd".repeat(32)), { code: "no-such-model" });
  await assert.rejects(new PrivateLane({ ...OPTIONS, solana: [one, other] }).open(MODEL), { code: "list-unsure" });
});
