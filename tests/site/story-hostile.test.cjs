const test = require("node:test");
const assert = require("node:assert/strict");
const { reply } = require("./page.cjs");
const { fakeWallet } = require("./fake-wallet.cjs");
const { failsUntilFixed } = require("../shared/fails-until-fixed.ts");
const { HOSTILE, asks, cat, end, guests, hello, openConnected, openStory, turn } = require("./story-feed.cjs");

const images = (page) => page.$$("img").length;
const texts = (page, selector) => page.$$(selector).map((n) => n.textContent);

async function told(...events) {
  const page = await openStory();
  await page.send(...events);
  return page;
}
const reader = (over = {}) => ({ name: "Mia", about: "a shy cat", by: "Sam", wallet: "7xKpBBBBBBBBBBBBBBBBBBBBBBBB9999", lines: 1, playing: true, ...over });
const profileWith = (character, visit, over = {}) => () => reply(200, { name: "", character, visit, visits: 1, ...over });

test("markup in a cast member's name, persona and traits is shown as text", async () => {
  const page = await told(hello({ cast: [cat({ name: HOSTILE, persona: HOSTILE, traits: [HOSTILE] })] }));

  assert.deepEqual([...texts(page, "[data-cast] .who__name"), ...texts(page, "[data-cast] .who__persona"), ...texts(page, "[data-cast] .who__traits span"), images(page)], [HOSTILE, HOSTILE, HOSTILE, 0]);
});

test("markup in a cast member's handle is shown as text in the introduction", async () => {
  const page = await told(hello({ cast: [cat({ handle: HOSTILE })] }));

  assert.deepEqual([page.$("[data-intro-names]").textContent, images(page)], [HOSTILE, 0]);
});

test("markup in a cast member's colour adds no element to the page", failsUntilFixed("story.js pastes the colour into markup", async () => {
  const page = await told(hello({ cast: [cat({ color: `"></span>${HOSTILE}` })] }));

  assert.deepEqual([texts(page, "[data-cast] .who__name"), images(page)], [["Lily"], 0]);
}));

test("markup in a reader's character, its description and its owner is shown as text", async () => {
  const page = await told(hello({ readers: [reader({ name: HOSTILE, about: HOSTILE, by: HOSTILE })] }));

  assert.deepEqual(
    [...texts(page, "[data-readers] .who__name"), ...texts(page, "[data-readers] .who__persona"), ...texts(page, "[data-readers] .who__by"), images(page)],
    [HOSTILE, `${HOSTILE} is ${HOSTILE}.`, `${HOSTILE}'s character`, 0],
  );
});

test("markup in the model's name is shown as text in the footer", async () => {
  const hi = hello();
  const page = await told({ ...hi, model: { ...hi.model, name: HOSTILE } });

  assert.deepEqual([page.$("[data-foot-model]").textContent.startsWith(`Model ${HOSTILE} · 2.0 MB`), images(page)], [true, 0]);
});

test("markup in the words as they arrive is shown as text", async () => {
  const page = await told(hello(), turn({ kind: "narration" }), { type: "text", n: 1, text: `${HOSTILE}.` });

  assert.deepEqual([...texts(page, "[data-log] .l__body"), images(page)], [`${HOSTILE}.`, 0]);
});

test("markup in a finished line is shown as text", async () => {
  const page = await told(hello(), turn(), end({ line: HOSTILE }));

  assert.deepEqual([...texts(page, "[data-log] .l__body"), images(page)], [`"${HOSTILE}"`, 0]);
});

test("markup in a guest speaker's name and description is shown as text", async () => {
  const guest = { name: HOSTILE, about: HOSTILE, wallet: "w" };
  const page = await told(hello(), turn({ who: "guest", name: HOSTILE, guest }));

  assert.deepEqual([page.$("[data-log] .l__who").textContent, page.$("[data-log] .l__who").title, images(page)], [HOSTILE, `${HOSTILE}, ${HOSTILE}`, 0]);
});

test("markup in the line that announces a reader's character is shown as text", async () => {
  const guest = { name: HOSTILE, about: HOSTILE, by: HOSTILE, wallet: HOSTILE, step: "arrives" };
  const page = await told(hello(), turn({ who: "guest", name: "Mia", guest }));

  assert.deepEqual([page.$("[data-log] .l--ask .l__who").textContent, page.$("[data-log] .l--ask .l__body").textContent, images(page)], [HOSTILE, `sends in ${HOSTILE}, ${HOSTILE}`, 0]);
});

test("markup in a reader's question and its asker is shown as text", async () => {
  const page = await told(hello(), turn({ ask: { id: 4, by: HOSTILE, text: HOSTILE } }));

  assert.deepEqual([page.$("[data-log] .l--ask .l__who").textContent, page.$("[data-log] .l--ask .l__body").textContent, images(page)], ['<img…1)">', `asks Lily, "${HOSTILE}"`, 0]);
});

test("markup in a chapter's opening is shown as text", async () => {
  const page = await told(hello(), { type: "chapter", chapter: 2, opening: HOSTILE });

  assert.deepEqual([page.$("[data-log] .chapter").textContent, images(page)], [`Chapter 2 · ${HOSTILE}`, 0]);
});

test("markup in what a character now talks about is shown as text", async () => {
  const page = await told(hello(), { type: "cast", cast: [{ id: "lily", persona: "A girl.", traits: [HOSTILE] }] });

  assert.deepEqual([texts(page, "[data-log] .note").at(-1), images(page)], [`Lily now talks about ${HOSTILE}.`, 0]);
});

test("markup in a wallet's name is shown as text in the list to pick from", async () => {
  const page = await openStory({ wallets: [fakeWallet(), fakeWallet({ name: HOSTILE })] });
  await page.send(hello({ asks }));

  page.$("[data-bar] [data-connect]").click();

  assert.deepEqual([texts(page, "[data-bar-wallets] button"), images(page)], [["Testwallet", HOSTILE], 0]);
});

test("markup in the reader's profile name is shown as text under the story", async () => {
  const page = await openConnected({ greeting: hello({ guests }), answer: profileWith(null, { state: "idle" }, { name: HOSTILE }) });

  assert.deepEqual([page.$("[data-bar-me]").textContent, images(page)], [HOSTILE, 0]);
});

test("markup in the reader's character is shown as text under the story", async () => {
  const page = await openConnected({ greeting: hello({ guests }), answer: profileWith({ name: HOSTILE, about: HOSTILE }, { state: "idle" }) });

  assert.deepEqual([page.$("[data-mine-who]").textContent, images(page)], [`${HOSTILE} is ${HOSTILE}.`, 0]);
});

test("markup in the line a character said on its visit is shown as text", async () => {
  const visit = { state: "idle", lines: [{ who: "Mia", line: HOSTILE }] };
  const page = await openConnected({ greeting: hello({ guests }), answer: profileWith({ name: "Mia", about: "a shy cat" }, visit) });

  assert.deepEqual([page.$("[data-bar-note]").textContent, images(page)], [`Mia was in the story and said, "${HOSTILE}"`, 0]);
});

test("markup in why a question was refused is shown as text", async () => {
  const page = await openConnected({ greeting: hello({ asks }), answer: () => reply(400, { message: HOSTILE }) });
  page.$("[data-ask-text]").value = "Why?";

  page.fire(page.$("[data-ask]"), "submit");
  await page.settle();

  assert.deepEqual([page.$("[data-bar-note]").textContent, images(page)], [HOSTILE, 0]);
});

test("markup in why a character was refused is shown as text", async () => {
  const answer = (_, options) => (options.method === "POST" ? reply(400, { message: HOSTILE }) : reply(200, { none: true }));
  const page = await openConnected({ greeting: hello({ guests }), answer });
  page.$("[data-guest-name]").value = "Mia";

  page.fire(page.$("[data-guest]"), "submit");
  await page.settle();

  assert.deepEqual([page.$("[data-bar-note]").textContent, images(page)], [HOSTILE, 0]);
});
