import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { askPrivately, Forwarders, Purse, straightTo } from "../../../../packages/private-question/ask/index.ts";
import type { Step } from "../../../../packages/private-question/ask/index.ts";
import { fromBase64 } from "../../../../packages/private-question/bytes.ts";
import type { PrivateQuestion } from "../../../../packages/private-question/index.ts";
import { askProgram } from "../../../../packages/private-question/known/ask-program.ts";
import type { Failure, KnownQuestion } from "../../../../packages/private-question/known/index.ts";
import { MachineLink } from "../../../../packages/private-question/machine-link/link.ts";
import { MachineProgram } from "../../../../packages/private-question/machine-link/program.ts";
import type { News } from "../../../../packages/private-question/machine-link/program.ts";
import { Server } from "../../../../packages/private-question/machine-link/server.ts";
import type { Turn } from "../../../../packages/private-question/machine-link/server.ts";
import { checkShown } from "../../../../packages/private-question/receipt/index.ts";
import type { Entry } from "../../../../packages/private-question/registry/index.ts";
import { aQuestion, makeMachines } from "../../../../packages/private-question/tests/a-question.ts";
import { found } from "../../../../tests/shared/found.ts";
import { aForwarder } from "./a-forwarder.ts";
import { SITE } from "./a-listed-machine.ts";
import { aDesk } from "./a-room.ts";
import { trialsFrom } from "../trials.ts";
import { aSite } from "./a-site.ts";

const inModels = (file: string): string => path.join(import.meta.dirname, "../../../../packages/model", file);
const PROGRAM = inModels("target/release/neuron-private-machine");
const MODEL = inModels("weights/stories260K.nllm");
const isMissing = !existsSync(PROGRAM) || !existsSync(MODEL);
const skip = isMissing && "build neuron-private-machine and convert the small models first";

const DAY = 86_400;
const NAMES_WITHOUT_A_MACHINE = 6;
const ONCE_UPON_A_TIME = [1, 403, 407, 261, 378];
const GREEDY = { temp: 0, minP: 0, repeat: 1, repeatWindow: 0 };
const LILY = ", there was a little girl named Lily. She loved to play outside in the park. One day,";

const entryOf = (machine: string, key: Entry["key"], model: string): Entry => {
  const now = Math.floor(Date.now() / 1000);
  return { machine, key, measurement: "", from: now - DAY, until: now + DAY, provider: 1, dataCenter: 1, hasEnded: false, models: [model] };
};

const spoiled = ({ question, answer }: KnownQuestion): KnownQuestion => ({ question, answer: { ...answer, work: new Uint8Array(32) } });

async function aRunningSite(t: TestContext, change = (known: KnownQuestion) => known) {
  const programs = await Promise.all([1, 2].map(() => MachineProgram.start(PROGRAM, [MODEL])));
  const model = found(programs[0]).listed.model;
  const others = (await makeMachines(NAMES_WITHOUT_A_MACHINE)).map(({ key }, at) => entryOf(String(at).repeat(64), key, model));
  const approved = [...programs.map(({ listed }) => entryOf(listed.machine, fromBase64(listed.lockKey), model)), ...others];
  const leaving = new AbortController();
  const known = change(await askProgram(found(programs[0]), aQuestion({ model, conversation: { kind: "tokens", tokens: [1, 2, 3] }, longestAnswer: 5 })));
  const failed: Failure[] = [];
  const startTrial = trialsFrom({ machines: approved.map(({ machine, key }) => ({ id: machine, key, model })), known: new Map([[model, [known]]]) });
  const desk = await aDesk({ listed: approved.map(({ machine }) => machine), startTrial, onFailed: (proof) => failed.push(proof) });
  const tells: News[] = [];
  const { url, logged } = await aSite(t, { desk, allowed: () => true });
  const links = programs.map((program) => {
    const server = new Server(url, leaving.signal);
    const turn = (told: Turn) => (tells.push(...told.tells), server.turn(told));
    const watched = { site: SITE, turn, join: server.join.bind(server) };
    return new MachineLink({ program, server: watched, signal: leaving.signal, say: () => undefined }).run();
  });
  t.after(async () => {
    leaving.abort();
    await Promise.all([...links, ...programs.map((program) => program.leave())]);
  });
  const purse = new Purse(straightTo(url));
  const forwarder = await aForwarder(t, url);
  const forwarders = new Forwarders(url, [forwarder.url]);
  const ask = async (question: PrivateQuestion): Promise<Step[]> => {
    const steps: Step[] = [];
    for await (const step of askPrivately({ way: forwarders.forOneQuestion(), purse, question, approved, signal: leaving.signal })) steps.push(step);
    return steps;
  };
  return { ask, model, tells, logged, failed, room: desk.room, passed: forwarder.passed };
}

test("a device gets a proven answer from two real machines through a forwarder and the site, in locked pieces of one size", { skip, timeout: 90_000 }, async (t) => {
  const { ask, model, tells, logged, passed } = await aRunningSite(t);
  const story = aQuestion({ model, conversation: { kind: "tokens", tokens: ONCE_UPON_A_TIME }, sampling: GREEDY, longestAnswer: 30 });

  const steps = await ask(story);
  const refused = await ask({ ...story, conversation: { kind: "text", turns: [{ from: "user", text: "Hello" }] } });
  const last = steps.at(-1);
  const shown = steps.flatMap((step) => (step.step === "words" ? [step.text] : [])).join("");
  const sizes = new Set(tells.flatMap((told) => (told.tell === "piece" ? [fromBase64(told.piece).length] : [])));

  assert.equal(last?.step, "answered");
  assert.equal(shown, LILY);
  assert.equal(new TextDecoder().decode(last.answer.words), LILY);
  assert.equal(await checkShown({ ...last, place: { index: 0, path: [] }, slot: 0 }), "good");
  assert.deepEqual([...sizes], [272]);
  assert.deepEqual(refused.filter(({ step }) => step !== "waiting"), [{ step: "no-answer", why: "unreadable" }]);
  assert.deepEqual([...new Set(passed.map(({ sent }) => sent.length))].sort((one, other) => one - other), [2_167, 66_679]);
  assert.deepEqual(logged, []);
});

test("two real machines whose answers aren't the known one get no question, and their signatures are the proof", { skip, timeout: 60_000 }, async (t) => {
  const { failed, room, tells } = await aRunningSite(t, spoiled);
  while (failed.length < 2) await new Promise((done) => setTimeout(done, 100));

  assert.equal(room.machines, 0);
  assert.equal(new Set(failed.map(({ machine }) => machine)).size, 2);
  assert.equal(tells.filter(({ tell }) => tell === "signed").length, 2);
});
