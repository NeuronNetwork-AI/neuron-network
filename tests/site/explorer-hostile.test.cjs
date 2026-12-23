const test = require("node:test");
const assert = require("node:assert/strict");
const { ADDRESS, LANE, LLM, SIGNATURE, info, network, openExplorer, transaction } = require("./explorer-page.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';
const images = (page) => page.$$("img").length;
const texts = (page, selector) => page.$$(selector).map((n) => n.textContent);

const openTx = (over) => openExplorer({ hash: `#/tx/${SIGNATURE}`, answer: network({ getTransaction: transaction(over) }) });
const base64 = (text) => Buffer.from(text.padEnd(64, "\0")).toString("base64");
const account = (owner, data) => ({ value: { owner, lamports: 1, executable: false, data: [data, "base64"] } });
const otherNetwork = (methods) => openExplorer({ query: "", local: { "neuron-explorer-endpoint": "http://127.0.0.1:8899" }, answer: network({ getSlot: 40, getMultipleAccounts: { value: [] }, ...methods }) });

test("markup in a transaction's program logs is shown as text", async () => {
  const page = await openTx({ logs: [HOSTILE] });

  assert.deepEqual([page.$("[data-view] .logs").textContent, images(page)], [HOSTILE, 0]);
});

test("markup in a transaction's account keys is shown as text", async () => {
  const page = await openTx({ keys: [HOSTILE] });

  assert.deepEqual([page.$("[data-view] td[data-label=\"Account\"] a").title, images(page)], [HOSTILE, 0]);
});

test("markup in why a transaction failed is shown as text", async () => {
  const page = await openTx({ err: { InstructionError: HOSTILE } });

  assert.deepEqual([page.view().includes(JSON.stringify({ InstructionError: HOSTILE })), images(page)], [true, 0]);
});

test("markup in the words the model wrote is shown as text", async () => {
  const logs = [`Program ${LLM} invoke [1]`, "Program log: units 1 tokens 1 pos 1 done 0", `Program log: ${HOSTILE}`, `Program ${LLM} success`];

  const page = await openTx({ logs, keys: [ADDRESS, LLM], programIdIndex: 1, data: "5" });

  assert.deepEqual([page.$("[data-view] .summary .said").textContent, images(page)], [`“${HOSTILE}”`, 0]);
});

test("markup in an error the network sends back is shown as text", async () => {
  const page = await openExplorer({ hash: `#/tx/${SIGNATURE}`, answer: network({ getTransaction: { error: { code: -32000, message: HOSTILE } } }) });

  assert.deepEqual([page.$("[data-view] .notice strong").textContent, images(page)], [HOSTILE, 0]);
});

test("markup in a character's name, its line and who said it is shown as text on the overview", async () => {
  const cast = [{ id: "lily", name: HOSTILE, session: "s", lines: 2 }];
  const turns = [{ n: 1, who: "lily", name: HOSTILE, line: HOSTILE, slots: [4, 5], stepTxs: 3, promptTx: HOSTILE }];

  const page = await openExplorer({ query: "?network=live", answer: network({ getSlot: 40, getMultipleAccounts: { value: [null] }, getSignaturesForAddress: [], getBlocks: [] }, info({ cast, turns })) });

  assert.deepEqual(
    [texts(page, "[data-view] .lines__who"), texts(page, "[data-view] .lines__line"), texts(page, "[data-view] .ex-card__said"), images(page)],
    [[HOSTILE], [`“${HOSTILE}”`], [HOSTILE], 0],
  );
});

const conversations = [
  ["markup in a lane conversation's chat messages is shown as text", `<|im_start|>user\n${HOSTILE}<|im_end|>`, `Asked: ${HOSTILE}`],
  ["markup in a lane conversation's plain text is shown as text", HOSTILE, HOSTILE],
];
for (const [name, text, expected] of conversations) {
  test(name, async () => {
    const conversation = { value: { tokens: [1], capacity: 8, status: "ready", text, model: HOSTILE, owner: HOSTILE, balance: 0, sampling: { tempQ16: 0, minPQ16: 0 } } };
    const answer = network({ getAccountInfo: account(LANE, base64("NLC1")), getSignaturesForAddress: [], getConversation: conversation });

    const page = await openExplorer({ hash: `#/address/${ADDRESS}`, answer });

    assert.deepEqual([page.$("[data-view] .story").textContent, images(page)], [expected, 0]);
  });
}

test("markup in a block's hash, roots and answers is shown as text", async () => {
  const answer = { conversation: HOSTILE, requestSlot: 1, tokens: [1], text: HOSTILE, ended: "turn" };
  const block = { blockTime: null, parentSlot: 8, blockhash: HOSTILE, previousBlockhash: "p", transactions: [], neuron: { stateRoot: HOSTILE, txRoot: HOSTILE, laneRoot: HOSTILE, answers: [answer] } };

  const page = await openExplorer({ hash: "#/block/9", answer: network({ getBlock: block }) });

  assert.deepEqual([texts(page, "[data-view] td[data-label=\"The answer\"]"), page.view().split(HOSTILE).length > 4, images(page)], [[`“${HOSTILE}”`], true, 0]);
});

test("markup in another network's version, genesis hash, health and block hashes is shown as text", async () => {
  const page = await otherNetwork({
    getVersion: { "solana-core": HOSTILE },
    getGenesisHash: HOSTILE,
    getHealth: { error: { code: -32005, message: HOSTILE } },
    getBlocks: [39],
    getBlock: { blockhash: HOSTILE, signatures: [], blockTime: null },
  });

  assert.deepEqual(
    [page.$("[data-view] .fine").textContent, page.$("[data-view] .pill--bad").textContent, page.$("[data-view] td[data-label=\"Block hash\"] span").title, page.view().includes(`version ${HOSTILE}`), images(page)],
    [`Genesis hash ${HOSTILE}`, HOSTILE, HOSTILE, true, 0],
  );
});
