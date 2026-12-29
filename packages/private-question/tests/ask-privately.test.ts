import test from "node:test";
import assert from "node:assert/strict";
import { found } from "../../../tests/shared/found.ts";
import { checkShown } from "../receipt/index.ts";
import { aQuestion, refusedAs } from "./a-question.ts";
import { all, askAt, reading, refusal, twoSay } from "./a-scripted-site.ts";
import type { Desk, Play } from "./a-scripted-site.ts";

const words = (text: string) => ({ step: "words", text });
const STARTS_OVER = { step: "starts-over" };

const twoAnswer: Play = async (desk) => [reading([...(await twoSay(desk, [0, 1], "Yes.")), await desk.signedBy([0, 1], "Yes.")])];

test("an answer from two machines is shown, checked, and handed over with what proves it", async (t) => {
  const { steps, posts } = await askAt(t, [async (desk) => [reading([], 3), ...(await twoAnswer(desk))]]);
  const taken = await all(steps);
  const last = found(taken.pop());

  assert.deepEqual(taken, [{ step: "waiting", ahead: 3 }, words("Yes.")]);
  assert.equal(last.step, "answered");
  assert.equal(new TextDecoder().decode(last.answer.words), "Yes.");
  assert.equal(await checkShown({ ...last, block: null }), "good");
  assert.deepEqual(posts.map(({ name }) => name), ["till", "tokens", "ask", "read", "read", "stop"]);
});

test("the site gets a key nobody can guess and the locked question, and nothing about the words", async (t) => {
  const { steps, posts } = await askAt(t, [twoAnswer]);
  await all(steps);
  const [, , ask, read, stop] = posts.map(({ body }) => body);

  assert.match(String(ask?.["key"]), /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual([Object.keys(ask ?? {}), Object.keys(Object(ask?.["locked"]))], [["key", "locked"], ["suite", "openings", "fingerprint", "body"]]);
  assert.deepEqual([read, stop], [{ key: ask?.["key"], from: 0 }, { key: ask?.["key"] }]);
});

test("each read starts after the last thing that was read", async (t) => {
  const split: Play = async (desk) => {
    const told = [...(await twoSay(desk, [0, 1], "Yes.")), await desk.signedBy([0, 1], "Yes.")];
    return [reading(told.slice(0, 4)), reading(told.slice(4))];
  };
  const { steps, posts } = await askAt(t, [split]);

  assert.equal((await all(steps)).at(-1)?.step, "answered");
  assert.deepEqual(posts.flatMap(({ name, body }) => (name === "read" ? [body["from"]] : [])), [0, 4]);
});

test("a machine that leaves before the other has begun is forgotten", async (t) => {
  const { steps } = await askAt(t, [async (desk) => {
    const gone = await desk.writer(2);
    return [reading([gone.started, await gone.says("No"), gone.left, ...(await twoSay(desk, [0, 1], "Yes.")), await desk.signedBy([0, 1], "Yes.")])];
  }]);

  assert.deepEqual((await all(steps)).map((step) => (step.step === "words" ? step.text : step.step)), ["Yes.", "answered"]);
});

test("when one of the two leaves, its place is taken and the words shown so far stay", async (t) => {
  const { steps } = await askAt(t, [async (desk) => {
    const [stays, leaves, comes] = [await desk.writer(0), await desk.writer(1), await desk.writer(2)];
    const before = [stays.started, leaves.started, await stays.says("Yes, it is."), await leaves.says("Yes,"), leaves.left];
    const after = [comes.started, await comes.says("Yes, it is."), await comes.ends(), await stays.ends(), await desk.signedBy([0, 2], "Yes, it is.")];
    return [reading([...before, ...after])];
  }]);

  assert.deepEqual((await all(steps)).map((step) => (step.step === "words" ? step.text : step.step)), ["Yes,", " it is.", "answered"]);
});

test("when both leave, or the two differed, the page starts over with two others", async (t) => {
  const endings = {
    left: (one: string, other: string) => [{ tell: "left", machine: one }, { tell: "left", machine: other }],
    differed: () => [{ tell: "checked-again" }],
  };
  for (const [name, ending] of Object.entries(endings)) {
    const { steps } = await askAt(t, [async (desk) => {
      const [one, other] = [await desk.writer(2), await desk.writer(3)];
      const before = [one.started, other.started, await one.says("No. "), await other.says("No. ")];
      return [reading([...before, ...ending(one.machine, other.machine), ...(await twoSay(desk, [0, 1], "Yes.")), await desk.signedBy([0, 1], "Yes.")])];
    }]);
    const taken = await all(steps);

    assert.deepEqual(taken.slice(0, -1), [words("No. "), STARTS_OVER, words("Yes.")], name);
    assert.equal(taken.at(-1)?.step, "answered", name);
  }
});

test("after starting over, a machine that leaves is replaced as before", async (t) => {
  const { steps } = await askAt(t, [async (desk) => {
    const [one, other, stays, leaves, comes] = [await desk.writer(3), await desk.writer(4), await desk.writer(0), await desk.writer(1), await desk.writer(2)];
    const before = [one.started, other.started, one.left, other.left, stays.started, leaves.started, await stays.says("Yes."), await leaves.says("Yes"), leaves.left];
    return [reading([...before, comes.started, await comes.says("Yes."), await stays.ends(), await comes.ends(), await desk.signedBy([0, 2], "Yes.")])];
  }]);

  assert.deepEqual((await all(steps)).map((step) => (step.step === "words" ? step.text : step.step)), ["starts-over", "Yes", ".", "answered"]);
});

test("when the site forgot the question, the same locked question is left there again, under a new key", async (t) => {
  const { steps, posts } = await askAt(t, [async (desk) => {
    const one = await desk.writer(0);
    return [reading([one.started, await one.says("Yes.")]), refusal(404, "box")];
  }, twoAnswer]);
  const taken = await all(steps);
  const asks = posts.filter(({ name }) => name === "ask");

  assert.deepEqual([taken[0], taken.at(-1)?.step], [STARTS_OVER, "answered"]);
  assert.equal(asks.length, 2);
  assert.notEqual(asks[0]?.token, asks[1]?.token);
  assert.deepEqual(asks[0]?.body["locked"], asks[1]?.body["locked"]);
  assert.notEqual(asks[0]?.body["key"], asks[1]?.body["key"]);
});

test("a site that keeps forgetting is asked three times and no more", async (t) => {
  const forgets: Play = async () => [refusal(404, "box")];
  const { steps, posts } = await askAt(t, [forgets, forgets, forgets, twoAnswer]);

  await assert.rejects(all(steps), { code: "box", message: "It said box." });
  assert.equal(posts.filter(({ name }) => name === "ask").length, 3);
});

test("a site that refuses for another reason isn't asked again", async (t) => {
  const { steps, posts } = await askAt(t, [async () => [refusal(400, "body")], twoAnswer]);

  await assert.rejects(all(steps), { code: "body", message: "It said body." });
  assert.deepEqual(posts.map(({ name }) => name), ["till", "tokens", "ask", "read", "stop"]);
});

test("a site that has too much to do is given a moment, and the answer goes on where it was", async (t) => {
  const { steps, posts } = await askAt(t, [async (desk) => [refusal(429, "rate"), ...(await twoAnswer(desk))]]);

  assert.equal((await all(steps)).at(-1)?.step, "answered");
  assert.deepEqual(posts.map(({ name }) => name), ["till", "tokens", "ask", "read", "read", "stop"]);
});

test("no answer is told with the reason", async (t) => {
  const { steps } = await askAt(t, [async () => [reading([{ tell: "no-answer", why: "no-machines-left" }])]]);

  assert.deepEqual(await all(steps), [{ step: "no-answer", why: "no-machines-left" }]);
});

test("an answer the site says is finished isn't taken without the whole of it, or with signatures for other words", async (t) => {
  const cutShort: Play = async (desk) => [reading([...(await twoSay(desk, [0, 1], "Yes.")).slice(0, -1), await desk.signedBy([0, 1], "Yes.")])];
  const never: Play = async (desk) => [reading([await desk.signedBy([0, 1], "Yes.")])];
  const otherWords: Play = async (desk) => [reading([...(await twoSay(desk, [0, 1], "Yes.")), await desk.signedBy([0, 1], "No.")])];
  const { steps } = await askAt(t, [otherWords]);

  assert.deepEqual((await all(steps)).at(-1), { step: "not-proven", why: "wrong-signature" });
  for (const play of [cutShort, never]) await assert.rejects(all((await askAt(t, [play, play, play])).steps), refusedAs("damaged"));
});

const changed: Play = async (desk) => {
  const [first, piece, ...rest] = await twoSay(desk, [0, 1], "Yes.");
  return [reading([found(first), { ...found(piece), piece: Buffer.alloc(272).toString("base64") }, ...rest])];
};
const differing: Play = async (desk) => {
  const [liar, honest] = [await desk.writer(0), await desk.writer(1)];
  const both = [liar.started, honest.started, await liar.says("No."), await honest.says("Yes."), await liar.ends(), await honest.ends()];
  return [reading([...both, await desk.signedBy([0, 1], "Yes.")])];
};

test("when one machine's pieces are junk, or say something else than it signed, the question is dropped and asked once more", async (t) => {
  for (const spoiled of [changed, differing]) {
    const { steps, posts } = await askAt(t, [spoiled, twoAnswer]);
    const taken = await all(steps);

    assert.deepEqual(taken.slice(0, -1), [STARTS_OVER, words("Yes.")]);
    assert.equal(taken.at(-1)?.step, "answered");
    assert.deepEqual(posts.map(({ name }) => name), ["till", "tokens", "ask", "read", "stop", "ask", "read", "stop"]);
  }
});

test("a replacement that leaves before it began doesn't take the good answer with it", async (t) => {
  const { steps } = await askAt(t, [async (desk) => {
    const [stays, leaves, neverBegins, comes] = [await desk.writer(0), await desk.writer(1), await desk.writer(2), await desk.writer(3)];
    const before = [stays.started, leaves.started, await stays.says("Yes."), await stays.ends(), leaves.left, neverBegins.left];
    return [reading([...before, comes.started, await comes.says("Yes."), await comes.ends(), await desk.signedBy([0, 3], "Yes.")])];
  }]);

  assert.deepEqual((await all(steps)).map((step) => (step.step === "words" ? step.text : step.step)), ["Yes.", "answered"]);
});

test("pieces that are junk three times, or a machine nobody asked, end it with an error and the question is dropped", async (t) => {
  const aThird: Play = async (desk) => [reading([...(await twoSay(desk, [0, 1], "Yes.")), (await desk.writer(2)).started])];
  for (const [plays, why] of [[[changed, changed, changed, twoAnswer], "damaged"], [[aThird, twoAnswer], "outside-the-pair"]] as const) {
    const { steps, posts } = await askAt(t, plays);
    await assert.rejects(all(steps), refusedAs(why));
    assert.equal(posts.at(-1)?.name, "stop");
  }
});

test("whoever stops asking, or leaves in the middle, has the question dropped at the site", async (t) => {
  const says: Play = async (desk) => [reading(await twoSay(desk, [0, 1], "Yes."))];
  const leaving = new AbortController();
  const stopped = await askAt(t, [says], { signal: leaving.signal });
  const left = await askAt(t, [says]);

  await assert.rejects(async () => {
    for await (const _ of stopped.steps) leaving.abort();
  }, { name: "AbortError" });
  for await (const { step } of left.steps) if (step === "words") break;
  assert.deepEqual([stopped.posts.at(-1)?.name, left.posts.at(-1)?.name], ["stop", "stop"]);
});

test("each question is paid with one genuine token, and only the asking carries it", async (t) => {
  const { steps, posts, till } = await askAt(t, [twoAnswer]);
  await all(steps);
  const [paid, ...others] = posts.flatMap(({ name, token }) => (token === undefined ? [] : [[name, token] as const]));
  const written = /^PrivateToken token="(.*)"$/.exec(found(paid)[1])?.[1] ?? "";

  assert.deepEqual([found(paid)[0], others], ["ask", []]);
  assert.equal(await till.takes(new Uint8Array(Buffer.from(written, "base64url"))), true);
});

test("a longer question is paid with more tokens, all different and all genuine", async (t) => {
  const question = aQuestion({ conversation: { kind: "text", turns: [{ from: "user", text: "a".repeat(300_000) }] } });
  const { steps, posts, till } = await askAt(t, [twoAnswer], { question });
  await all(steps);
  const paid = found(posts.find(({ name }) => name === "ask")).token ?? "";
  const written = paid.split(", ").map((one) => /^PrivateToken token="(.*)"$/.exec(one)?.[1] ?? "");

  assert.equal(new Set(written).size, 5);
  for (const token of written) assert.equal(await till.takes(new Uint8Array(Buffer.from(token, "base64url"))), true);
});

test("when the site doesn't take a token any more, new ones are fetched once", async (t) => {
  const old = refusal(401, "token");
  const once = await askAt(t, [twoAnswer], { refusedAsks: [old] });
  const always = await askAt(t, [twoAnswer], { refusedAsks: [old, old] });

  assert.equal((await all(once.steps)).at(-1)?.step, "answered");
  assert.deepEqual(once.posts.map(({ name }) => name), ["till", "tokens", "ask", "till", "tokens", "ask", "read", "stop"]);
  await assert.rejects(all(always.steps), { code: "token" });
});

test("a question refused for another reason isn't asked again", async (t) => {
  const { steps, posts } = await askAt(t, [twoAnswer], { refusedAsks: [refusal(400, "group")] });

  await assert.rejects(all(steps), { code: "group", message: "It said group." });
  assert.equal(posts.filter(({ name }) => name === "ask").length, 1);
});

test("a device with too few tokens left for a long question gets more, and keeps what it doesn't use", async (t) => {
  const { posts, purse } = await askAt(t, []);
  const { signal } = new AbortController();
  const taken = [...(await purse.take(2, signal)), ...(await purse.take(5, signal)), ...(await purse.take(3, signal))];

  assert.equal(new Set(taken.map(String)).size, 10);
  assert.equal(posts.filter(({ name }) => name === "tokens").length, 2);
});

test("new tokens are fetched only when all five are used", async (t) => {
  const { steps, posts, purse } = await askAt(t, [twoAnswer]);
  const fetched = () => posts.filter(({ name }) => name === "tokens").length;
  const { signal } = new AbortController();
  await all(steps);
  for (let used = 1; used < 5; used += 1) await purse.take(1, signal);

  assert.equal(fetched(), 1);
  await purse.take(1, signal);
  assert.equal(fetched(), 2);
});
