const test = require("node:test");
const assert = require("node:assert/strict");
const { openTerminal } = require("./terminal-page.cjs");
const { reply } = require("./page.cjs");

const MODELS = [{ id: "smol", name: "SmolLM2", line: "A small model." }];
const ANSWER = { reply: "A private hello.", tokens: [5, 6, 7], ended: 1, receipt: { id: "a".repeat(64), model: "Model111", machines: ["One111", "Two111"], recorded: true }, salt: "b".repeat(64) };

class EventSource {
  constructor(url) {
    EventSource.opened.push(url);
  }
  close() {}
}

/** The chat page, on a terminal whose GET /feed/private answers `privately`, and whose POST
 *  /feed/private answers `answer`. */
async function openPrivate({ privately = reply(200, { open: true, textMax: 500, maxNew: 192 }), answer = () => reply(200, ANSWER) } = {}) {
  EventSource.opened = [];
  const copied = [];
  const fetch = (url, request) => {
    if (url.endsWith("/feed/private")) return request.method === "POST" ? answer(JSON.parse(request.body)) : privately;
    if (url === "/rpc/info") return reply(200, { turns: [] });
    return request.method === "POST" ? reply(200, { chat: "c1", turn: 1 }) : reply(200, { models: MODELS, textMax: 500 });
  };
  const navigator = { clipboard: { writeText: async (text) => copied.push(text) } };
  const page = await openTerminal({ fetch, globals: { EventSource, navigator } });
  const sentTo = () => page.requests.filter((r) => r.options.method === "POST").map((r) => [r.url, JSON.parse(r.options.body)]);
  const turnOn = async () => {
    page.$("[data-private]").click();
    await page.settle();
  };
  return { ...page, copied, sentTo, turnOn };
}

test("the Private switch is hidden where the terminal has no private answers", async () => {
  for (const privately of [reply(404, { error: "closed" }), reply(200, { models: MODELS })]) {
    const page = await openPrivate({ privately });
    assert.equal(page.$("[data-private]").hidden, true);
  }
});

test("off by default, a message goes on chain as before", async () => {
  const page = await openPrivate();
  assert.deepEqual([page.$("[data-private]").hidden, page.$("[data-private]").getAttribute("aria-checked")], [false, "false"]);

  await page.say("hello");

  assert.deepEqual(page.sentTo(), [["/feed/chat", { text: "hello", model: "smol" }]]);
});

test("with Private on, the message goes to the private route and its answer is shown as private", async () => {
  const page = await openPrivate();
  await page.turnOn();

  await page.say("a  private   question");

  assert.deepEqual(page.sentTo(), [["/feed/private", { text: "a private question", model: "smol" }]]);
  assert.equal(page.$$(".m__text").at(-1).textContent, "A private hello.");
  assert.match(page.$$(".m__chain").at(-1).textContent, /Private, not on chain/);
  assert.deepEqual(EventSource.opened, [], "no conversation on chain is opened");
  assert.match(page.$("[data-note]").textContent, /aren't written on the chain/);
  assert.deepEqual([page.$("[data-title]").hidden, page.$("[data-public]").hidden], [true, true], "the page isn't named for it, nor called public");
});

test("nothing of a private message is kept in the browser", async () => {
  const page = await openPrivate();
  await page.turnOn();

  await page.say("a private question");

  const kept = [page.window.sessionStorage, page.window.localStorage].flatMap((area) => ["neuron.cli.typed", "neuron.cli.recents", "neuron.cli.chat"].map((k) => area.getItem(k) || ""));
  assert.ok(kept.every((v) => !v.includes("private question")), kept.join(" | "));
});

test("the receipt the reader copies holds what a check needs", async () => {
  const page = await openPrivate();
  await page.turnOn();
  await page.say("a private question");

  page.$$(".m__chain").at(-1).click();
  await page.settle();

  assert.deepEqual(JSON.parse(page.copied[0]), { receipt: ANSWER.receipt.id, salt: ANSWER.salt, prompt: "a private question", answer: ANSWER.reply, tokens: ANSWER.tokens, model: "Model111", machines: ["One111", "Two111"] });
});

test("a private message the terminal can't answer shows why, and no answer", async () => {
  const page = await openPrivate({ answer: () => reply(503, { error: "machines", message: "A private answer needs two approved machines." }) });
  await page.turnOn();

  await page.say("a private question");

  assert.equal(page.$$(".m--error").at(-1).textContent, "A private answer needs two approved machines.");
  assert.equal(page.$$(".m__chain").length, 0);
});

test("turning Private off sends the next message on chain again", async () => {
  const page = await openPrivate();
  await page.turnOn();
  await page.turnOn();

  await page.say("hello");

  assert.deepEqual(page.sentTo().map(([url]) => url), ["/feed/chat"]);
});
