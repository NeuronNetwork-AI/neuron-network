const { loadPage, reply } = require("./page.cjs");
const { fakeWallet, announce } = require("./fake-wallet.cjs");

const open = { sheets: 3, wallets: 2, size: 10, picks: 30 };
const line = (n, over = {}) => ({ n, who: "lily", name: "Lily", kind: "speech", question: `Question ${n}`, line: `Line ${n}`, before: [], ...over });
const sheet = (lines = [line(1), line(2)], id = "s1") => ({ sheet: id, lines });

function server({ info = () => reply(200, { picks: open }), deal = () => reply(200, sheet()), check = () => reply(200, { sign: "ten picks" }), send = () => reply(200, { ok: true, ...open, sheets: 4 }) } = {}) {
  return (url, options) => {
    if (url === "/rpc/info") return info();
    const body = JSON.parse(options.body);
    if (body.message) return send(body);
    return body.picks ? check(body) : deal(body);
  };
}

async function openPicks({ answer = server(), wallets = [fakeWallet()], session = {} } = {}) {
  const page = loadPage({ html: "picks/index.html", scripts: ["wallet.js", "picks/picks.js"], url: "https://neuronnetwork.dev/picks/", fetch: answer, session, globals: { scrollBy() {} } });
  announce(page, ...wallets);
  await page.settle();
  return page;
}

async function connect(page) {
  page.$("[data-connect]").click();
  await page.settle();
}
async function reading(options) {
  const page = await openPicks(options);
  await connect(page);
  return page;
}
async function mark(page, ...picks) {
  for (const pick of picks) {
    page.$(`[data-pick="${pick}"]`).click();
    await page.settle();
  }
}
async function send(page) {
  page.$("[data-send]").click();
  await page.settle();
}

module.exports = { connect, line, mark, openPicks, reading, send, server, sheet };
