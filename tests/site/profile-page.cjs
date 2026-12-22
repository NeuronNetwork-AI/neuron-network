const { loadPage, reply } = require("./page.cjs");
const { fakeWallet, announce } = require("./fake-wallet.cjs");

const WALLET = "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz";
const OTHER = "9aBcBBBBBBBBBBBBBBBBBBBBBBBBBBBB7xYz";

const record = (over = {}) => ({ wallet: WALLET, name: "Sam", since: "2026-12-01T12:00:00Z", character: { name: "Mia", about: "a shy cat", trait: "shy", type: "cat", love: "the moon" }, visit: { state: "idle" }, visits: 0, said: 0, lines: [], questions: { asked: 0, recent: [] }, picks: { marked: 0 }, ...over });

async function openProfile({ answer = () => reply(200, record()), query = "", wallets = [fakeWallet()] } = {}) {
  const page = loadPage({ html: "profile/index.html", scripts: ["wallet.js", "profile/profile.js"], url: `https://neuronnetwork.dev/profile/${query}`, fetch: answer });
  announce(page, ...wallets);
  await page.settle();
  return page;
}
const openTheirs = (over, wallet = WALLET) => openProfile({ query: `?wallet=${wallet}`, wallets: [], answer: () => reply(200, record({ wallet, ...over })) });

async function openOwn(options) {
  const page = await openProfile(options);
  page.$("[data-connect]").click();
  await page.settle();
  return page;
}

module.exports = { OTHER, WALLET, openOwn, openProfile, openTheirs, record };
