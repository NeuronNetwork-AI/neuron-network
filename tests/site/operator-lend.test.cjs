const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage, reply } = require("./page.cjs");
const { failsUntilFixed } = require("../shared/fails-until-fixed.ts");

const HOSTILE = '<img src=x onerror="alert(1)">';
const MACHINE = "AbcdEFGHijklMNOPqrstUVWXyz";
const machine = (over = {}) => ({ key: MACHINE, status: "trial", written: 12, wrong: 1, ...over });
const wallet = (address, sign = async () => new Uint8Array([9, 8, 7])) => ({ address, sign });
const machines = (...rows) => () => reply(200, { machines: rows });
const signIn = (body) => reply(200, body.wallet ? { sign: `sign in ${body.wallet}` } : { pass: body.message.replace("sign in", "pass of") });
const prepared = () => reply(200, { sign: "the words", signIn: { uri: "https://neuronnetwork.dev" } });

async function opened({ connected = wallet("WalletA"), mine = machines(), link = prepared, walletScriptLate = false } = {}) {
  const now = { connected };
  const NeuronWallet = { current: () => now.connected, base64: (bytes) => Buffer.from(bytes).toString("base64") };
  const page = loadPage({
    html: "operators/index.html",
    scripts: ["operators/lend.js"],
    url: "https://neuronnetwork.dev/operators/",
    fetch: (url, { body }) => {
      const posted = JSON.parse(body);
      if (url.endsWith("/sign-in")) return signIn(posted);
      return url.endsWith("/mine") ? mine(posted.pass) : link(url);
    },
    globals: { NeuronWallet: walletScriptLate ? undefined : NeuronWallet },
  });
  await page.settle();
  page.window.NeuronWallet = NeuronWallet;
  const switchTo = async (next) => {
    now.connected = next;
    page.window.dispatchEvent(new page.window.CustomEvent("neuron:wallet"));
    await page.settle();
  };
  const linkMachine = async (address) => {
    page.$("#link-machine").value = address;
    page.fire(page.$("[data-link]"), "submit");
    await page.settle();
  };
  return { ...page, switchTo, linkMachine };
}
const rows = (page) => page.$$("[data-mine-rows] tr").map((tr) => tr.children.map((td) => td.textContent));
const note = (page) => page.$("[data-mine-note]").textContent;
const answer = (page) => page.$("[data-link-answer]").textContent;

test("without a wallet the page asks for one and offers no form", async () => {
  const page = await opened({ connected: null });

  assert.equal(note(page), "Connect your wallet with the button at the top of the page to link a machine and see yours.");
  assert.deepEqual([page.$("[data-link]").hidden, page.requests.length], [true, 0]);
});

test("a wallet's machines are listed with their status and answers", async () => {
  const page = await opened({ mine: machines(machine()) });

  assert.deepEqual(rows(page), [["Abcd…WXyz", "trial", "12", "1"]]);
  assert.equal(page.$("[data-mine]").hidden, false);
});

test("a wallet script that loads after this one still has its wallet seen", async () => {
  const page = await opened({ connected: null, mine: machines(machine()), walletScriptLate: true });
  const before = page.requests.length;

  await page.switchTo(wallet("WalletA"));

  assert.deepEqual([before, rows(page).length], [0, 1]);
});

test("a wallet with no machines is told so", async () => {
  const page = await opened();

  assert.deepEqual([note(page), page.$("[data-mine]").hidden], ["No machine is linked to this wallet yet.", true]);
});

test("a site where lending is closed says so", async () => {
  const page = await opened({ mine: () => reply(404, { error: "lend" }) });

  assert.equal(note(page), "Lending with a wallet isn't open here yet.");
});

test("machines already shown stay when a later look fails", async () => {
  let looks = 0;
  const page = await opened({ mine: () => ((looks += 1) === 1 ? reply(200, { machines: [machine()] }) : reply(503, {})) });

  page.intervals[0].fn();
  await page.settle();

  assert.equal(looks, 2);
  assert.deepEqual([rows(page).length, page.$("[data-mine]").hidden], [1, false]);
});

test("another wallet whose machines don't load isn't shown the first wallet's", async () => {
  const page = await opened({ mine: (pass) => (pass === "pass of WalletA" ? reply(200, { machines: [machine()] }) : reply(503, {})) });

  await page.switchTo(wallet("WalletB"));

  assert.deepEqual([note(page), page.$("[data-mine]").hidden], ["Your machines didn't load. This page tries again every 30 seconds.", true]);
});

const lateList = "lend.js shows whichever list arrives last, even when it is for a wallet that is no longer connected";
test("a slow list for the wallet before doesn't replace the connected wallet's", failsUntilFixed(lateList, async () => {
  let answerFirst;
  const first = new Promise((resolve) => (answerFirst = resolve));
  const page = await opened({ mine: (pass) => (pass === "pass of WalletA" ? first : reply(200, { machines: [machine({ written: 200 })] })) });
  await page.switchTo(wallet("WalletB"));

  answerFirst(reply(200, { machines: [machine({ written: 7 })] }));
  await page.settle();

  assert.deepEqual(rows(page), [["Abcd…WXyz", "trial", "200", "1"]]);
}));

test("markup in a machine's address and status is shown as text", async () => {
  const page = await opened({ mine: machines(machine({ key: HOSTILE, status: HOSTILE })) });

  assert.deepEqual([rows(page)[0].slice(0, 2), page.$$("[data-mine-rows] img").length], [["<img…1)\">", HOSTILE], 0]);
});

test("a signed link shows the command with the site, the signed words and the signature", async () => {
  const page = await opened();

  await page.linkMachine(`  ${MACHINE}  `);

  assert.equal(page.requests.at(-1).url, "/feed/operators/link");
  assert.equal(page.requests.some(({ url }) => url.includes("WalletA")), false);
  assert.equal(page.$("[data-link-cmd-text]").textContent, 'neuron-node link --to https://neuronnetwork.dev --data-dir "<the folder you gave --data-dir>" --words dGhlIHdvcmRz --signature CQgH');
  assert.equal(page.$("[data-link-cmd]").hidden, false);
});

const refused = async (message) => {
  if (new TextDecoder().decode(message) !== "the words") return new Uint8Array([1]);
  throw new Error("User rejected the request");
};
const notLinked = [
  ["a wallet that doesn't sign", { connected: wallet("WalletA", refused) }, "Nothing was linked, because the wallet didn't sign."],
  ["an address the server refuses", { link: () => reply(400, { message: "That isn't a machine's address." }) }, "That isn't a machine's address."],
  ["words to sign that don't load", { link: () => reply(200, "<html>gateway</html>") }, "The words to sign didn't load. Try again in a moment."],
];
for (const [what, options, said] of notLinked) {
  test(`${what} shows the reason and no command`, async () => {
    const page = await opened(options);

    await page.linkMachine(MACHINE);

    assert.deepEqual([answer(page), page.$("[data-link-cmd]").hidden], [said, true]);
  });
}
