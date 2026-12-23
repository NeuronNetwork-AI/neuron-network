const { loadPage, reply } = require("./page.cjs");

const WALLET = "Vote111111111111111111111111111111111111111";
const ACCOUNT = "SysvarC1ock11111111111111111111111111111111";
const DELEGATE = "SysvarRent111111111111111111111111111111111";

const report = (over = {}) => ({ kind: "wallet", address: WALLET, tokens: {}, history: { read: 3, all: true, from: 993600, to: 2030400 }, losses: [], delegates: [], closers: [], fakes: [], fakeCount: 0, handovers: [], strangers: 0, ...over });
const approval = (over = {}) => ({ account: ACCOUNT, delegate: DELEGATE, program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", mint: DELEGATE, allowed: "5", balance: "0", decimals: 0, ...over });

async function openCheckup({ answer = () => reply(200, report()), globals = {} } = {}) {
  const page = loadPage({ html: "checkup/index.html", scripts: ["checkup/detect.js", "checkup/fix.js", "checkup/checkup.js"], url: "https://neuronnetwork.dev/checkup/", fetch: answer, globals: { CSS: { escape: (s) => s }, ...globals } });
  const check = async (address = WALLET) => {
    page.$("[data-address]").value = address;
    page.fire(page.$("[data-form]"), "submit");
    await page.settle();
  };
  const texts = (selector) => page.$$(selector).map((n) => n.textContent);
  return { ...page, check, texts };
}

async function scanned(over) {
  const page = await openCheckup({ answer: () => reply(200, report(over)) });
  await page.check();
  return page;
}

module.exports = { openCheckup, scanned, report, approval, WALLET, ACCOUNT, DELEGATE };
