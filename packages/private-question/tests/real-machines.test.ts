import test from "node:test";
import assert from "node:assert";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aQuestion } from "./a-question.ts";
import { RealNetwork } from "./a-real-network.ts";

const inModels = (path: string): string => fileURLToPath(new URL(`../../model/${path}`, import.meta.url));
const PROGRAM = inModels("target/release/neuron-private-machine");
const MODEL = inModels("weights/stories260K.nllm");
const isMissing = !existsSync(PROGRAM) || !existsSync(MODEL);
const skip = isMissing && "build neuron-private-machine and convert the small models first";

const ONCE_UPON_A_TIME = [1, 403, 407, 261, 378];
const GREEDY = { temp: 0, minP: 0, repeat: 1, repeatWindow: 0 };

test("two real machines answer a private question, and one that can't be read is refused by both", { skip, timeout: 60_000 }, async (t) => {
  const program = { command: PROGRAM, args: [MODEL] };
  const network = await RealNetwork.start([program, program]);
  t.after(() => network.leave());
  const story = aQuestion({ model: network.model, conversation: { kind: "tokens", tokens: ONCE_UPON_A_TIME }, sampling: GREEDY, longestAnswer: 30 });

  const told = await network.ask(story);
  const sizes = new Set(network.passedOn.map(({ length }) => length));
  const refused = await network.ask({ ...story, conversation: { kind: "text", turns: [{ from: "user", text: "Hello" }] } });

  assert.strictEqual(told.accepted?.verdict, "good");
  assert.deepStrictEqual([told.shown, [...sizes]], [", there was a little girl named Lily. She loved to play outside in the park. One day,", [272]]);
  assert.deepStrictEqual([refused.noAnswer, refused.shown], ["unreadable", ""]);
});
