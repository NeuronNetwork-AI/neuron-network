import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { PrivateConversation } from "../ask/index.ts";
import type { PrivateQuestion, Turn } from "../index.ts";
import { aQuestion } from "./a-question.ts";
import { all, askAt, reading, twoSay } from "./a-scripted-site.ts";
import type { Play } from "./a-scripted-site.ts";

const user = (text: string): Turn => ({ from: "user", text });
const model = (text: string): Turn => ({ from: "model", text });

async function talking(t: TestContext, answers: readonly (string | null)[], { system, said }: { system?: string; said?: Turn[] } = {}) {
  const asked: PrivateQuestion[] = [];
  const ways: string[][] = [];
  const plays = answers.map((says): Play => async (desk) => {
    asked.push(await desk.asked());
    if (says === null) return [reading([{ tell: "no-answer", why: "machines-disagree" }])];
    return [reading([...(await twoSay(desk, [0, 1], says)), await desk.signedBy([0, 1], says)])];
  });
  const { way, purse, approved } = await askAt(t, plays);
  const wayForOneQuestion = () => {
    const names: string[] = [];
    ways.push(names);
    return (errand: Parameters<typeof way>[0]) => (names.push(errand.name), way(errand));
  };
  const { sampling, longestAnswer } = aQuestion();
  const talk = new PrivateConversation({ wayForOneQuestion, purse, approvedNow: async () => approved, model: aQuestion().model, sampling, longestAnswer, ...(system === undefined ? {} : { system }), ...(said === undefined ? {} : { said }) });
  const ask = (text: string) => all(talk.ask(text, new AbortController().signal));
  const turns = () => asked.map(({ conversation }) => (conversation.kind === "text" ? conversation.turns : []));
  return { talk, ask, asked, ways, turns };
}

test("each question is sent with everything said before it", async (t) => {
  const { ask, turns, talk } = await talking(t, ["Two.", "Four.", "Six."], { system: "Count." });
  for (const text of ["One?", "Three?", "Five?"]) assert.equal((await ask(text)).at(-1)?.step, "answered");
  const system: Turn = { from: "system", text: "Count." };

  assert.deepEqual(turns(), [
    [system, user("One?")],
    [system, user("One?"), model("Two."), user("Three?")],
    [system, user("One?"), model("Two."), user("Three?"), model("Four."), user("Five?")],
  ]);
  assert.deepEqual(talk.said, [user("One?"), model("Two."), user("Three?"), model("Four."), user("Five?"), model("Six.")]);
});

test("no two questions share a secret, a seed or a way there", async (t) => {
  const { ask, asked, ways } = await talking(t, ["Yes.", "No."]);
  await ask("Is it?");
  await ask("Is it?");
  const [one, other] = asked;

  assert.notEqual(one?.seed, other?.seed);
  assert.notDeepEqual(one?.salt, other?.salt);
  assert.notDeepEqual(one?.requestId, other?.requestId);
  assert.deepEqual(ways, [["ask", "read", "stop"], ["ask", "read", "stop"]]);
});

test("a question that got no answer is left out of what is sent next", async (t) => {
  const { ask, turns } = await talking(t, ["Two.", null, "Six."]);
  await ask("One?");
  assert.deepEqual(await ask("Three?"), [{ step: "no-answer", why: "machines-disagree" }]);
  await ask("Five?");

  assert.deepEqual(turns().at(-1), [user("One?"), model("Two."), user("Five?")]);
});

test("when a talk outgrows the largest question, its oldest turns are left out and the newest stay", async (t) => {
  const { ask, turns, talk } = await talking(t, ["a", "b", "c"], { system: "Be kind." });
  const long = "x".repeat(600_000);
  await ask(long);
  await ask(`${long}2`);
  await ask("And now?");

  assert.deepEqual(turns().map((sent) => sent.map(({ text }) => text.length)), [[8, 600_000], [8, 600_001], [8, 600_001, 1, 8]]);
  assert.equal(talk.said.length, 6);
});

test("a question that is too long by itself is refused, and nothing is sent", async (t) => {
  const { ask, asked } = await talking(t, ["a"]);

  await assert.rejects(ask("x".repeat(1_100_000)), { refusal: "question-too-long" });
  assert.deepEqual(asked, []);
});

test("a second question waits for the answer to the one before it", async (t) => {
  const { talk, ask } = await talking(t, ["Two.", "Four."]);
  const first = talk.ask("One?", new AbortController().signal);
  await first.next();

  await assert.rejects(ask("Three?"), /still waiting for its last answer/);
  await first.return(undefined);
  assert.equal((await ask("Three?")).at(-1)?.step, "answered");
});

test("nothing is left of a talk that ended", async (t) => {
  const { talk, ask, turns } = await talking(t, ["Two.", "Four."]);
  await ask("One?");
  talk.end();
  await ask("Three?");

  assert.deepEqual(turns().at(-1), [user("Three?")]);
});

test("a conversation that was kept goes on where it stopped", async (t) => {
  const { ask, turns } = await talking(t, ["Wednesday."], { said: [user("Is it Tuesday?"), model("Yes.")] });

  await ask("And tomorrow?");

  assert.deepEqual(turns(), [[user("Is it Tuesday?"), model("Yes."), user("And tomorrow?")]]);
});
