const test = require("node:test");
const assert = require("node:assert/strict");
const { openTerminal } = require("./terminal-page.cjs");
const { reply } = require("./page.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';
const injected = (page) => page.$$("img").filter((img) => img.hasAttribute("onerror")).length;

async function talk(event) {
  const page = await openTerminal();
  await page.begin();
  await page.hear(event);
  return page;
}

test("markup in what the reader typed is shown as text", async () => {
  const page = await openTerminal();

  await page.say(HOSTILE);

  assert.deepEqual([page.texts(".m--you"), page.texts("[data-recents] button"), injected(page)], [[HOSTILE], [HOSTILE], 0]);
});

const events = [
  ["markup in the model's words is shown as text", { type: "text", turn: 1, text: HOSTILE }, ".m__text"],
  ["markup in a finished reply is shown as text", { type: "end", turn: 1, reply: HOSTILE, steps: 1 }, ".m__text"],
  ["markup in the server's error is shown as text", { type: "error", turn: 1, message: HOSTILE }, ".m--error"],
  ["markup in why a conversation closed is shown as text", { type: "closed", message: HOSTILE }, ".m--note"],
];
for (const [name, event, where] of events) {
  test(name, async () => {
    const page = await talk(event);

    assert.deepEqual([page.texts(where), injected(page)], [[HOSTILE], 0]);
  });
}

test("markup in a model's name and line is shown as text", async () => {
  const page = await openTerminal({ models: [{ id: "x", name: HOSTILE, line: HOSTILE }] });

  page.$("[data-pick]").click();

  assert.deepEqual([page.texts(".menu__about"), page.$("[data-pick-name]").textContent, injected(page)], [[HOSTILE], HOSTILE, 0]);
});

test("markup in the live story's names and lines is shown as text", async () => {
  const page = await openTerminal({ info: { turns: [{ n: 1, who: "lily", name: HOSTILE, line: HOSTILE }] } });

  assert.deepEqual([page.$("[data-story-show] b").textContent, page.$("[data-story-show] span").textContent, injected(page)], [HOSTILE, `${HOSTILE} ${HOSTILE}`, 0]);
});

test("markup in a command the page doesn't know is shown as text", async () => {
  const page = await openTerminal();

  await page.say("/<img/onerror=x>");

  assert.deepEqual([page.texts(".m--note"), injected(page)], [["There's no command called /<img/onerror=x>. Type /help for the list."], 0]);
});

test("markup in a saved recent conversation is shown as text", async () => {
  const saved = JSON.stringify([{ id: "c9", title: HOSTILE, model: "retired", name: HOSTILE, at: 1, turns: [{ turn: 1, text: HOSTILE, reply: HOSTILE, steps: 1 }] }]);
  const page = await openTerminal({ local: { "neuron.cli.recents": saved } });

  page.$("[data-recents] button").click();
  await page.settle();

  assert.deepEqual([page.texts(".m__who"), page.texts(".m__text"), injected(page)], [[HOSTILE], [HOSTILE], 0]);
});

test("markup in the reason a holder can't sign in is shown as text", async () => {
  const wallet = { address: "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz", name: HOSTILE };
  const NeuronWallet = { current: () => wallet, resume: async () => wallet, choices: () => [] };
  const EventSource = class {};
  const models = [{ id: "big", name: "Big", line: "l", holders: true }];
  const page = await openTerminal({ models, post: () => reply(403, { message: HOSTILE }), globals: { EventSource, NeuronWallet } });

  await page.say("hello");

  assert.deepEqual([page.$("[data-wallet-status]").textContent, page.texts(".wallet__name"), injected(page)], [HOSTILE, [HOSTILE], 0]);
});
