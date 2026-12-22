const test = require("node:test");
const assert = require("node:assert/strict");
const { scanned, approval, WALLET, DELEGATE } = require("./checkup-page.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';
const fake = (n) => ({ imitates: `real${n}`.padEnd(32, "x"), fake: `fake${n}`.padEnd(32, "y"), ends: "start", dust: { asset: "SOL", amount: "1", decimals: 9 }, firstAt: 1000000, times: 1, sig: "s" });

test("a wallet with nothing wrong says so and counts every transaction", async () => {
  const page = await scanned();

  assert.deepEqual([page.texts("[data-summary] h2"), page.texts("[data-summary] .cu__sub")], [["Nothing wrong found"], ["From all 3 transactions, Jan 12, 1970 to Jan 24, 1970."]]);
});

test("a wallet with no history says it has no transactions yet", async () => {
  const page = await scanned({ kind: "empty", history: { read: 0 } });

  assert.deepEqual(page.texts("[data-summary] .cu__sub"), ["This address has no transactions yet."]);
});

test("a token's mint is not treated as a wallet", async () => {
  const page = await scanned({ kind: "mint" });

  assert.deepEqual([page.texts("[data-results] h2"), page.$$("[data-summary]")], [["That address isn't a wallet"], []]);
});

test("markup in a token's symbol is shown as text", async () => {
  const page = await scanned({ tokens: { [DELEGATE]: { symbol: HOSTILE } }, delegates: [approval()] });

  assert.deepEqual([page.texts(".cu__perm-h b"), page.$$("[data-results] img")], [[HOSTILE], []]);
});

test("five real addresses are shown and the rest wait behind a button", async () => {
  const page = await scanned({ fakes: [1, 2, 3, 4, 5, 6, 7].map(fake), fakeCount: 7 });

  assert.deepEqual([page.$$(".cu__groups dl[hidden]").length, page.texts(".cu__all")], [2, ["Show 2 more fakes"]]);
});

test("asking for the rest shows every group and removes the button", async () => {
  const page = await scanned({ fakes: [1, 2, 3, 4, 5, 6].map(fake), fakeCount: 6 });

  page.$(".cu__all").click();

  assert.deepEqual([page.$$(".cu__groups dl[hidden]"), page.$$(".cu__all"), page.$$(".cu__groups dl").length], [[], [], 6]);
});

test("unticking every permission leaves nothing to remove", async () => {
  const page = await scanned({ delegates: [approval()] });

  page.$(".cu__perm input").checked = false;
  page.fire(page.$(".cu__perm input"), "change");

  assert.deepEqual([page.$("[data-fix]").textContent, page.$("[data-fix]").disabled], ["Pick a permission to remove", true]);
});

test("a token account offers to check the wallet that holds it", async () => {
  const page = await scanned({ kind: "token-account", wallet: WALLET });

  page.$("[data-results] button").click();
  await page.settle();

  assert.deepEqual([page.requests.length, page.$("[data-address]").value], [2, WALLET]);
});
