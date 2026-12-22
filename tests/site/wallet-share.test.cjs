const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage } = require("./page.cjs");
const { fakeWallet, announce } = require("./fake-wallet.cjs");

function open(url = "https://neuronnetwork.dev/") {
  const beacons = [];
  const navigator = { sendBeacon: (path) => beacons.push(path) };
  const page = loadPage({ html: "index.html", scripts: ["wallet.js"], url, globals: { navigator } });
  return { page, beacons, wallet: page.window.NeuronWallet };
}
const plain = (value) => JSON.parse(JSON.stringify(value));

test("connecting a wallet is counted without saying which wallet", async () => {
  const { page, beacons } = open();
  announce(page, fakeWallet());

  page.$("[data-nav-connect]").click();
  await page.settle();

  assert.deepEqual(beacons, ["/hit/wallet"]);
});

test("a copy of the site on one's own machine counts nothing", () => {
  const { beacons, wallet } = open("http://localhost:4173/");

  wallet.count("share");

  assert.deepEqual(beacons, []);
});

test("sharing a visit links the site and writes the post for X", () => {
  const { wallet } = open();

  const share = wallet.shareOf({ path: "/feed/share/abc/1", text: "Lily & Ben" }, "/feed");

  assert.deepEqual(plain(share), { url: "https://neuronnetwork.dev/feed/share/abc/1", x: "https://x.com/intent/post?text=Lily%20%26%20Ben&url=https%3A%2F%2Fneuronnetwork.dev%2Ffeed%2Fshare%2Fabc%2F1" });
});

test("a share pointing anywhere but the share pages is refused", () => {
  const { wallet } = open();

  assert.equal(wallet.shareOf({ path: "//evil.test/x", text: "" }, "/feed"), null);
});

test("a profile with nothing to share gives no link", () => {
  const { wallet } = open();

  assert.equal(wallet.shareOf(undefined, "/feed"), null);
});

test("a long address is shortened and a short one is left whole", () => {
  const { wallet } = open();

  assert.deepEqual([wallet.short("7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz"), wallet.short("abcdefghijkl")], ["7xKp…3fQz", "abcdefghijkl"]);
});
