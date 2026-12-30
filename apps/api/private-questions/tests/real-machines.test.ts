import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { askPrivately, Forwarders, Purse, straightTo, trustingTheSite } from "../../../../packages/private-question/ask/index.ts";
import type { Answered, Step } from "../../../../packages/private-question/ask/index.ts";
import { fromBase64 } from "../../../../packages/private-question/bytes.ts";
import type { Bytes } from "../../../../packages/private-question/bytes.ts";
import type { PrivateQuestion } from "../../../../packages/private-question/index.ts";
import { PrivateLane } from "../../../../packages/lane-client/private/index.ts";
import type { PrivateAnswer } from "../../../../packages/lane-client/private/index.ts";
import { askProgram } from "../../../../packages/private-question/known/ask-program.ts";
import type { Failure, KnownQuestion } from "../../../../packages/private-question/known/index.ts";
import { MachineLink } from "../../../../packages/private-question/machine-link/link.ts";
import { MachineProgram } from "../../../../packages/private-question/machine-link/program.ts";
import type { News } from "../../../../packages/private-question/machine-link/program.ts";
import { Server } from "../../../../packages/private-question/machine-link/server.ts";
import type { Turn } from "../../../../packages/private-question/machine-link/server.ts";
import { checkShown, writeShown } from "../../../../packages/private-question/receipt/index.ts";
import type { Entry } from "../../../../packages/private-question/registry/index.ts";
import { aQuestion, makeMachines } from "../../../../packages/private-question/tests/a-question.ts";
import { anAccount, aTokenKey, RULES, StandInService } from "../../../../packages/private-question/tests/a-registry.ts";
import { found } from "../../../../tests/shared/found.ts";
import { trialsFrom } from "../trials.ts";
import { aForwarder } from "./a-forwarder.ts";
import { SITE } from "./a-listed-machine.ts";
import { aDesk } from "./a-room.ts";
import { aSite } from "./a-site.ts";

const inModels = (file: string): string => path.join(import.meta.dirname, "../../../../packages/model", file);
const PROGRAM = inModels("target/release/neuron-private-machine");

const whyNot = (...files: string[]): string | false => ![PROGRAM, ...files].every((file) => existsSync(file)) && "build neuron-private-machine and convert the small models first";

const DAY = 86_400;
const SLOWEST_MS = 10_000;
const NAMES_WITHOUT_A_MACHINE = 6;

const entryOf = (machine: string, key: Entry["key"], model: string): Entry => {
  const now = Math.floor(Date.now() / 1000);
  return { machine, key, measurement: "", from: now - DAY, until: now + DAY, provider: 1, dataCenter: 1, hasEnded: false, models: [model] };
};

type Machines = { readonly model: readonly string[]; readonly asks: PrivateQuestion["conversation"]; readonly change?: (known: KnownQuestion) => KnownQuestion };

async function aRunningSite(t: TestContext, { model: options, asks, change = (known) => known }: Machines) {
  const programs = await Promise.all([1, 2].map(() => MachineProgram.start(PROGRAM, options)));
  const model = found(programs[0]).listed.model;
  const others = (await makeMachines(NAMES_WITHOUT_A_MACHINE)).map(({ key }, at) => entryOf(String(at).repeat(64), key, model));
  const approved = [...programs.map(({ listed }) => entryOf(listed.machine, fromBase64(listed.lockKey), model)), ...others];
  const leaving = new AbortController();
  const known = change(await askProgram(found(programs[0]), aQuestion({ model, conversation: asks, longestAnswer: 5 })));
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
  const purse = new Purse(straightTo(url), trustingTheSite);
  const forwarder = await aForwarder(t, url);
  const forwarders = new Forwarders(url, [forwarder.url]);
  return { url, forwarders, purse, approved, signal: leaving.signal, model, tells, logged, failed, room: desk.room, passed: forwarder.passed };
}

async function keyShownBy(site: string): Promise<Bytes> {
  const { key } = (await straightTo(site)({ name: "till", body: {}, signal: AbortSignal.timeout(SLOWEST_MS) })) as { key: string };
  return fromBase64(key);
}

async function aListService(t: TestContext, entries: readonly Entry[], tokenKey: Bytes): Promise<string> {
  const machines = entries.map(({ machine, key, from, until, models }, at): [string, Bytes] => [`address-${at}`, anAccount({ machine, key, from, until, models })]);
  const now = Math.floor(Date.now() / 1000);
  const accounts = new Map([...machines, ["token-key", aTokenKey(tokenKey, { from: now - DAY, until: now + DAY })]]);
  const service = new StandInService("", accounts);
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

async function all(steps: AsyncIterable<Step>): Promise<Step[]> {
  const taken: Step[] = [];
  for await (const step of steps) if (step.step !== "left") taken.push(step);
  return taken;
}

const STORY_MODEL = inModels("weights/stories260K.nllm");
const STORIES = { model: [STORY_MODEL], asks: { kind: "tokens", tokens: [1, 2, 3] } } as const;
const skip = whyNot(STORY_MODEL);
const ONCE_UPON_A_TIME = [1, 403, 407, 261, 378];
const GREEDY = { temp: 0, minP: 0, repeat: 1, repeatWindow: 0 };
const LILY = ", there was a little girl named Lily. She loved to play outside in the park. One day,";

const spoiled = ({ question, answer }: KnownQuestion): KnownQuestion => ({ question, answer: { ...answer, work: new Uint8Array(32) } });
const CHAT_MODEL = inModels("weights/smollm2-360m-instruct.nllm");
const CHAT_FOLDER = inModels("weights/smollm2-360m-instruct");
const CHAT = { model: [CHAT_MODEL, "--chat", CHAT_FOLDER], asks: { kind: "text", turns: [{ from: "user", text: "Hi" }] } } as const;

function runAgain(t: TestContext, answered: Answered, model: readonly string[]) {
  const folder = mkdtempSync(path.join(os.tmpdir(), "shown-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = path.join(folder, "shown.json");
  writeFileSync(file, writeShown({ ...answered, block: null }));
  const { status, stdout } = spawnSync(PROGRAM, ["check", file, ...model], { encoding: "utf8" });
  return { status, says: stdout.split(":")[0] };
}

describe("two real machines", { concurrency: true }, () => {
  test("a device gets a proven answer from two real machines through a forwarder and the site, in locked pieces of one size", { skip, timeout: 90_000 }, async (t) => {
    const { forwarders, purse, approved, signal, model, tells, logged, passed } = await aRunningSite(t, STORIES);
    const ask = (question: PrivateQuestion) => all(askPrivately({ way: forwarders.forOneQuestion(), purse, question, approved, signal }));
    const story = aQuestion({ model, conversation: { kind: "tokens", tokens: ONCE_UPON_A_TIME }, sampling: GREEDY, longestAnswer: 30 });

    const steps = await ask(story);
    const refused = await ask({ ...story, conversation: { kind: "text", turns: [{ from: "user", text: "Hello" }] } });
    const last = steps.at(-1);
    const shown = steps.flatMap((step) => (step.step === "words" ? [step.text] : [])).join("");
    const sizes = new Set(tells.flatMap((told) => (told.tell === "piece" ? [fromBase64(told.piece).length] : [])));

    assert.equal(last?.step, "answered");
    assert.equal(shown, LILY);
    assert.equal(new TextDecoder().decode(last.answer.words), LILY);
    assert.equal(await checkShown({ ...last, block: null }), "good");
    assert.deepEqual(runAgain(t, last, STORIES.model), { status: 0, says: "The same" });
    assert.deepEqual(runAgain(t, { ...last, answer: { ...last.answer, words: fromBase64("Tm8u") } }, STORIES.model), { status: 1, says: "Not signed" });
    assert.deepEqual([...sizes], [272]);
    assert.deepEqual(refused.filter(({ step }) => step !== "waiting"), [{ step: "no-answer", why: "unreadable" }]);
    assert.deepEqual([...new Set(passed.map(({ sent }) => sent.length))].sort((one, other) => one - other), [2_167, 66_679]);
    assert.deepEqual(logged, []);
  });

  test("two real machines whose answers aren't the known one get no question, and their signatures are the proof", { skip, timeout: 60_000 }, async (t) => {
    const { failed, room, tells } = await aRunningSite(t, { ...STORIES, change: spoiled });
    while (failed.length < 2) await new Promise((done) => setTimeout(done, 100));

    assert.equal(room.machines, 0);
    assert.equal(new Set(failed.map(({ machine }) => machine)).size, 2);
    assert.equal(tells.filter(({ tell }) => tell === "signed").length, 2);
  });

  test("an app asks three questions in one private conversation through the kit, and the last answer knows what the opening one said", { skip: whyNot(CHAT_MODEL, CHAT_FOLDER), timeout: 240_000 }, async (t) => {
    const { url, approved, model, logged } = await aRunningSite(t, CHAT);
    const forwarders = await Promise.all([1, 2].map(async () => aForwarder(t, url)));
    const solana = await Promise.all([1, 2].map(async () => aListService(t, approved, await keyShownBy(url))));
    const lane = new PrivateLane({ site: url, forwarders: forwarders.map((one) => one.url), solana, program: "list", rules: { ...RULES, models: new Set([model]) } });
    const conversation = await lane.open(model, { sampling: GREEDY, maxNew: 24 });
    const answers: PrivateAnswer[] = [];
    let streamed = "";
    for (const text of ["My name is Zoe.", "What is 2 plus 2?", "What is my name?"]) answers.push(await conversation.ask(text, { onText: (words) => (streamed += words) }));

    assert.equal(streamed, answers.map(({ text }) => text).join(""));
    assert.match(answers[2]?.text ?? "", /Zoe/);
    assert.deepEqual(answers.map(({ proof }) => runAgain(t, proof, CHAT.model)), Array(3).fill({ status: 0, says: "The same" }));
    assert.deepEqual(logged, []);
  });
});
