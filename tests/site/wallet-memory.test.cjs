const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage } = require("./page.cjs");
const { fakeWallet, announce } = require("./fake-wallet.cjs");

const ADDRESS = "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz";
const REMEMBERED = { "neuron.wallet": "Testwallet", "neuron.wallet.address": ADDRESS };

async function comeBack(wallets, local = REMEMBERED) {
  const page = loadPage({ html: "index.html", scripts: ["wallet.js"], url: "https://neuronnetwork.dev/", local });
  announce(page, ...wallets);
  await page.settle(100);
  return page;
}
const kept = (page) => ["neuron.wallet", "neuron.wallet.address"].map((k) => page.window.localStorage.getItem(k));

test("a remembered wallet connects again without prompting the reader", async () => {
  const wallet = fakeWallet();

  const page = await comeBack([wallet]);

  assert.deepEqual([wallet.asked, page.window.NeuronWallet.current().address], [["silent"], ADDRESS]);
});

test("a remembered wallet that is gone leaves the button saying Connect", async () => {
  const page = await comeBack([]);

  assert.deepEqual([page.$("[data-nav-connect]").textContent, kept(page)], ["Connect", ["Testwallet", null]]);
});

test("a wallet that no longer trusts the site leaves the button saying Connect", async () => {
  const page = await comeBack([fakeWallet({ refuses: true })]);

  assert.equal(page.$("[data-nav-connect]").textContent, "Connect");
});

test("a saved address that isn't an address is never shown", async () => {
  const page = loadPage({ html: "index.html", scripts: ["wallet.js"], url: "https://neuronnetwork.dev/", local: { "neuron.wallet": "Testwallet", "neuron.wallet.address": "<img onerror=x>" } });

  assert.equal(page.$("[data-nav-connect]").textContent, "Connect");
});

test("forgetting removes the wallet's name and address from the device", async () => {
  const page = await comeBack([fakeWallet()]);

  page.window.NeuronWallet.forget();
  await page.settle();

  assert.deepEqual([kept(page), page.window.NeuronWallet.current(), page.$("[data-nav-connect]").textContent], [[null, null], null, "Connect"]);
});
