const test = require("node:test");
const assert = require("node:assert/strict");
const { openCheckup, report, approval, WALLET } = require("./checkup-page.cjs");
const { reply } = require("./page.cjs");

const BLOCKHASH = "SysvarStakeHistory1111111111111111111111111";
const answers = (url) => {
  if (url === "/checkup/blockhash") return reply(200, { blockhash: BLOCKHASH });
  if (url === "/checkup/permissions") return reply(200, { delegates: [] });
  return reply(200, report({ delegates: [approval()] }));
};

async function remove(wallet) {
  const NeuronWallet = { current: () => wallet, resume: async () => wallet, choices: () => (wallet ? [wallet] : []) };
  const page = await openCheckup({ answer: answers, globals: { NeuronWallet } });
  await page.check();
  page.$("[data-fix]").click();
  await page.settle(2000);
  return page;
}
const wallet = (over = {}) => ({ name: "Testwallet", address: WALLET, send: async () => new Uint8Array(64), open: async () => null, ...over });

test("a wallet that can't send from a page is told to use another", async () => {
  const page = await remove(wallet({ send: null }));

  assert.equal(page.$(".cu__fixout").textContent, "Testwallet can't send a transaction from a web page. Open this page in Phantom or Solflare and try again.");
});

test("a reader who says no is told nothing was sent", async () => {
  const page = await remove(wallet({ send: async () => Promise.reject(new Error("User rejected the request")) }));

  assert.deepEqual([page.$(".cu__fixout").textContent, page.$("[data-fix]").disabled], ["You didn't approve it, so nothing was sent.", false]);
});

test("removed permissions are reported once Solana no longer shows them", async () => {
  const page = await remove(wallet());

  assert.deepEqual([page.$(".cu__ok").textContent, page.$$("[data-fix]")], ["Done. 1 permission removed. View the transaction ↗", []]);
});

test("another wallet than the one checked is not asked to sign", async () => {
  const sent = [];
  const other = wallet({ address: "1".repeat(32), send: async (tx) => sent.push(tx) });
  other.open = async () => other;

  const page = await remove(other);

  assert.deepEqual([page.$(".cu__fixout").textContent, sent], ["The connected wallet is 1111…1111. Only Vote…1111 can remove its own permissions, so connect that wallet instead.", []]);
});
