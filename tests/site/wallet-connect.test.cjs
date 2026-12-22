const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage } = require("./page.cjs");
const { fakeWallet, announce } = require("./fake-wallet.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';

function open(wallets = [], options = {}) {
  const page = loadPage({ html: "index.html", scripts: ["wallet.js"], url: "https://neuronnetwork.dev/", ...options });
  announce(page, ...wallets);
  return page;
}
async function clickConnect(page) {
  page.$("[data-nav-connect]").click();
  await page.settle();
}
const button = (page) => page.$("[data-nav-connect]").textContent;
const said = (page) => page.$("[data-nav-pop]").textContent;

test("a browser with no wallet is pointed at Phantom", async () => {
  const page = open();

  await clickConnect(page);

  assert.equal(said(page), "This browser has no Solana wallet. Phantom is a free one. Install it, then reload this page.");
});

test("a phone with no wallet is offered the page inside Phantom", async () => {
  const page = open([], { coarse: true });

  await clickConnect(page);

  assert.equal(page.$("[data-nav-pop] a").href, "https://phantom.app/ul/browse/https%3A%2F%2Fneuronnetwork.dev%2F?ref=https%3A%2F%2Fneuronnetwork.dev");
});

test("the only wallet connects at a click and the button shows its address", async () => {
  const page = open([fakeWallet()]);

  await clickConnect(page);

  assert.deepEqual([button(page), page.window.localStorage.getItem("neuron.wallet")], ["7xKp…3fQz", "Testwallet"]);
});

test("a wallet that refuses is reported and nothing is remembered", async () => {
  const page = open([fakeWallet({ refuses: true })]);

  await clickConnect(page);

  assert.deepEqual([button(page), said(page), page.window.localStorage.getItem("neuron.wallet")], ["Connect", "The wallet didn't connect. Nothing was shared.", null]);
});

test("two wallets ask the reader to pick, with a name holding markup shown as text", async () => {
  const page = open([fakeWallet(), fakeWallet({ name: HOSTILE, icon: "https://evil.test/i.png" })]);

  await clickConnect(page);

  assert.deepEqual([page.$$("[data-nav-pop] button").map((b) => b.textContent), page.$$("[data-nav-pop] img")], [["Testwallet", HOSTILE], []]);
});

test("a second click puts the list of wallets away", async () => {
  const page = open([fakeWallet(), fakeWallet({ name: "Other" })]);
  await clickConnect(page);

  await clickConnect(page);

  assert.equal(page.$("[data-nav-pop]").hidden, true);
});

test("a wallet that signs another message than the page showed is refused", async () => {
  const page = open([fakeWallet({ signs: () => new Uint8Array([1]) })]);
  await clickConnect(page);

  await assert.rejects(page.window.NeuronWallet.current().sign(new Uint8Array([2])), /the wallet changed the message/);
});

test("a wallet that signs gives back its signature", async () => {
  const page = open([fakeWallet()]);
  await clickConnect(page);

  const signature = await page.window.NeuronWallet.current().sign(new Uint8Array([2]));

  assert.deepEqual([...signature], [9, 8, 7]);
});
