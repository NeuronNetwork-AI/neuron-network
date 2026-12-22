const test = require("node:test");
const assert = require("node:assert/strict");
const { reply } = require("./page.cjs");
const { fakeWallet } = require("./fake-wallet.cjs");
const { openOwn, openProfile, openTheirs, record } = require("./profile-page.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';
const images = (page) => page.$$("img").length;
const texts = (page, selector) => page.$$(selector).map((n) => n.textContent);

test("markup in a profile's name is shown as text", async () => {
  const page = await openTheirs({ name: HOSTILE });

  assert.deepEqual([page.$("[data-name]").textContent, page.document.title, images(page)], [HOSTILE, `${HOSTILE} · Neuron Network`, 0]);
});

test("markup in a character's name and description is shown as text", async () => {
  const page = await openTheirs({ character: { name: HOSTILE, about: HOSTILE } });

  assert.deepEqual([page.$("[data-char]").textContent, images(page)], [`${HOSTILE} is ${HOSTILE}.`, 0]);
});

test("markup in who said a line and what was said is shown as text", async () => {
  const page = await openTheirs({ lines: [{ who: HOSTILE, line: HOSTILE, at: "2026-12-01T12:00:00Z" }] });

  assert.deepEqual([...texts(page, "[data-said] .s__who"), ...texts(page, "[data-said] .s__body"), images(page)], [HOSTILE, HOSTILE, 0]);
});

test("markup in a question, who it was for and the answer is shown as text", async () => {
  const page = await openTheirs({ questions: { asked: 1, recent: [{ to: HOSTILE, text: HOSTILE, line: HOSTILE }] } });

  assert.deepEqual([...texts(page, "[data-questions] .q__asked"), ...texts(page, "[data-questions] .q__answer"), images(page)], [`Asked ${HOSTILE} “${HOSTILE}”`, `${HOSTILE} said, “${HOSTILE}”`, 0]);
});

test("markup where a count belongs adds nothing to the page", async () => {
  const page = await openTheirs({ visits: HOSTILE });

  assert.deepEqual([page.$('[data-stat="visits"]').textContent, images(page)], ["NaN", 0]);
});

test("markup in why a new name was refused is shown as text", async () => {
  const answer = (_, options) => (options.method === "POST" ? reply(400, { message: HOSTILE }) : reply(200, record()));
  const page = await openOwn({ answer });
  page.$("[data-display]").value = "Robin";

  page.fire(page.$("[data-namer]"), "submit");
  await page.settle();

  assert.deepEqual([page.$("[data-namer-note]").textContent, images(page)], [HOSTILE, 0]);
});

test("markup in a wallet's name is shown as text in the list to pick from", async () => {
  const page = await openProfile({ wallets: [fakeWallet(), fakeWallet({ name: HOSTILE })] });

  page.$("[data-connect]").click();

  assert.deepEqual([texts(page, "[data-wallets] button"), images(page)], [["Testwallet", HOSTILE], 0]);
});
