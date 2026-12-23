const test = require("node:test");
const assert = require("node:assert/strict");
const { reply } = require("./page.cjs");
const { fakeWallet } = require("./fake-wallet.cjs");
const { OTHER, WALLET, openOwn, openProfile, openTheirs, record } = require("./profile-page.cjs");

const shown = (page) => page.$$("[data-panel]").filter((p) => !p.hidden).map((p) => p.dataset.panel);
const waiting = (page) => page.$("[data-wait]").textContent;
const looking = (answer) => openProfile({ query: `?wallet=${WALLET}`, wallets: [], answer });
const noAnswer = "The profile didn't load, because the server didn't answer.";

const answers = [
  ["a server that can't be reached is said plainly", () => Promise.reject(new TypeError("down")), noAnswer],
  ["a server that fails is said plainly", () => reply(500, {}), noAnswer],
  ["an answer that isn't JSON counts as no answer", () => reply(200, "<html>"), noAnswer],
  ["another wallet's profile is not shown under this one", () => reply(200, record({ wallet: OTHER })), noAnswer],
  ["a wallet with no profile is said so", () => reply(200, { none: true }), "That wallet has no profile here yet."],
  ["a 404 saying there is none means no profile", () => reply(404, { error: "none" }), "That wallet has no profile here yet."],
  ["a server with no profiles says they aren't open", () => reply(404, "<html>"), "Profiles aren't open right now. The story itself is still running."],
];
for (const [name, answer, expected] of answers) {
  test(name, async () => {
    const page = await looking(answer);

    assert.equal(waiting(page), expected);
  });
}

test("trying again after a failure shows the profile", async () => {
  const replies = [reply(503, {}), reply(200, record({ name: "Sam" }))];
  const page = await looking(() => replies.shift());

  page.$("[data-wait-again]").click();
  await page.settle();

  assert.deepEqual([page.$("[data-name]").textContent, shown(page).includes("who")], ["Sam", true]);
});

test("a link that doesn't hold a wallet address asks the server nothing", async () => {
  const page = await openProfile({ query: "?wallet=hello", wallets: [] });

  assert.deepEqual([waiting(page), page.requests.length], ["That link doesn't hold a Solana wallet address.", 0]);
});

test("a visitor with no wallet is shown what a profile holds", async () => {
  const page = await openProfile({ wallets: [] });

  assert.deepEqual([shown(page), page.requests.length], [["start"], 0]);
});

test("a profile with no name shows the short wallet address", async () => {
  const page = await openTheirs({ name: "" });

  assert.equal(page.$("[data-name]").textContent, "7xKp…3fQz");
});

test("a profile with no visits, questions or lines shows no empty boxes", async () => {
  const page = await openTheirs({});

  assert.deepEqual([shown(page), page.$("[data-said-box]").hidden], [["who", "character", "stats", "next"], true]);
});

test("a count of one is written in the singular", async () => {
  const page = await openTheirs({ visits: 1 });

  assert.equal(page.$('[data-stat="visits"]').nextElementSibling.textContent, "visit to the story");
});

test("only the three newest visits are listed, newest first", async () => {
  const lines = [1, 2, 3, 4].map((n) => ({ who: "Mia", line: `visit ${n}`, at: `2026-12-0${n}T12:00:00Z` }));

  const page = await openTheirs({ lines });

  assert.deepEqual(page.$$("[data-said] .s__body").map((n) => n.textContent), ["visit 4", "visit 3", "visit 2"]);
});

test("a failed refresh keeps the profile already on the page", async () => {
  const replies = [reply(200, record({ visit: { state: "now" } })), reply(503, {})];
  const page = await looking(() => replies.shift());

  page.intervals[0].fn();
  await page.settle();

  assert.deepEqual([page.requests.length, shown(page).includes("who")], [2, true]);
});

const rename = async (page, name) => {
  page.$("[data-display]").value = name;
  page.fire(page.$("[data-namer]"), "submit");
  await page.settle();
};
const posts = (page) => page.requests.filter((r) => r.options.method === "POST").length;
const saving = (post) => (_, options) => (options.method === "POST" ? post() : reply(200, record()));

test("a name that is already theirs is not sent", async () => {
  const page = await openOwn();

  await rename(page, "  Sam ");

  assert.deepEqual([page.$("[data-namer-note]").textContent, posts(page)], ["Sam is your name already.", 0]);
});

test("a name the server can't be reached for says it didn't go through", async () => {
  const page = await openOwn({ answer: saving(() => Promise.reject(new TypeError("down"))) });

  await rename(page, "Robin");

  assert.deepEqual([page.$("[data-namer-note]").textContent, page.$("[data-save-name]").disabled], ["That didn't go through. Check your connection and try again.", false]);
});

test("a name the wallet doesn't sign is not saved", async () => {
  const wallets = [fakeWallet({ signs: () => new Uint8Array([0]) })];
  const page = await openOwn({ wallets, answer: saving(() => reply(200, { sign: "name me" })) });

  await rename(page, "Robin");

  assert.deepEqual([page.$("[data-namer-note]").textContent, posts(page)], ["Nothing was saved, because the wallet didn't sign it.", 1]);
});

test("disconnecting puts the reader's profile away", async () => {
  const page = await openOwn();

  page.$("[data-leave]").click();

  assert.deepEqual([shown(page), page.window.localStorage.getItem("neuron.wallet")], [["start"], null]);
});
