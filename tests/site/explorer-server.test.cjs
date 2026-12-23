const test = require("node:test");
const assert = require("node:assert/strict");
const { reply } = require("./page.cjs");
const { ADDRESS, DEVNET, SIGNATURE, info, network, openExplorer } = require("./explorer-page.cjs");

const said = (page) => page.$("[data-view] .notice strong").textContent;
const link = (page) => page.$("[data-conn-text]").textContent;
const down = () => Promise.reject(new TypeError("down"));

const unreachable = [
  ["a devnet that can't be reached says so", { answer: down }, "Can't reach Solana's devnet right now."],
  ["a devnet answering something that isn't JSON counts as unreachable", { answer: () => reply(200, "<html>") }, "Can't reach Solana's devnet right now."],
  ["a live chain picked by link and unreachable stays on the live chain", { answer: down, query: "?network=live" }, "The live characters can't be reached right now."],
];
for (const [name, options, expected] of unreachable) {
  test(name, async () => {
    const page = await openExplorer(options);

    assert.deepEqual([said(page), link(page)], [expected, "Can't reach this network"]);
  });
}

test("a live chain nobody picked falls back to devnet and says so", async () => {
  const page = await openExplorer({ query: "", answer: (url) => (url === DEVNET ? reply(503, {}) : down()) });

  assert.deepEqual([page.$("[data-fallback]").hidden, said(page)], [false, "Solana's devnet is busy."]);
});

const refusals = [
  ["a network that is asked too often is called busy", 429, "Solana's devnet is busy."],
  ["a network that wants a token says to add one", 401, "This network needs an access token (401). Add it under Other…."],
];
for (const [name, status, expected] of refusals) {
  test(name, async () => {
    const page = await openExplorer({ answer: () => reply(status, {}) });

    assert.equal(said(page), expected);
  });
}

const missingBlocks = [
  ["a skipped slot is said to have no block", -32007, "Skipped", "There's no block 9. That slot was skipped."],
  ["a block not made yet is said to be unavailable", -32004, "Not available", "Block 9 isn't available. It may not have been made yet."],
  ["a block older than the server keeps names the oldest it has", -32001, "cleaned up, first available block: 5000", "Block 9 is too old to show here. Solana devnet keeps only its recent blocks, from about 5,000 on."],
];
for (const [name, code, message, expected] of missingBlocks) {
  test(name, async () => {
    const page = await openExplorer({ hash: "#/block/9", answer: network({ getBlock: { error: { code, message } } }) });

    assert.equal(said(page), expected);
  });
}

test("a block that is too old offers one a little newer than the oldest kept", async () => {
  const error = { code: -32001, message: "first available block: 5000" };

  const page = await openExplorer({ hash: "#/block/9", answer: network({ getBlock: { error } }) });

  assert.equal(page.$("[data-view] .notice a").href, "#/block/5120");
});

const absent = [
  ["a block the network answers with nothing for is said not to exist", "#/block/9", { getBlock: null }, "There's no block 9 on Solana devnet."],
  ["a block number too large to be one is refused", "#/block/99999999999999999999", {}, "That isn't a valid block number."],
  ["a transaction the network doesn't have is said so", `#/tx/${SIGNATURE}`, { getTransaction: null }, "This transaction isn't on Solana devnet. It may be on the other network, too old for this RPC to keep, or not landed yet."],
  ["a transaction signature with other characters in it is refused", "#/tx/not-a-signature", {}, "That isn't a valid transaction signature."],
];
for (const [name, hash, methods, expected] of absent) {
  test(name, async () => {
    const page = await openExplorer({ hash, answer: network(methods) });

    assert.equal(said(page), expected);
  });
}

test("an address with no account says it doesn't exist here", async () => {
  const page = await openExplorer({ hash: `#/address/${ADDRESS}`, answer: network({ getAccountInfo: { value: null }, getSignaturesForAddress: [] }) });

  assert.equal(page.$("[data-view] .summary__text").textContent, "This account doesn't exist on Solana devnet. It may be on the other network, or it was closed.");
});

test("another network with no blocks and no language model says no blocks yet", async () => {
  const answer = network({ getSlot: 0, getMultipleAccounts: { value: [] }, getBlocks: [] });

  const page = await openExplorer({ query: "", local: { "neuron-explorer-endpoint": "http://127.0.0.1:8899" }, answer });

  assert.equal(page.$("[data-view] .empty").textContent, "No blocks yet.");
});

test("a network that can't list blocks says so and still shows its status", async () => {
  const answer = network({ getSlot: 7, getMultipleAccounts: { value: [] } });

  const page = await openExplorer({ query: "", local: { "neuron-explorer-endpoint": "http://127.0.0.1:8899" }, answer });

  assert.equal(page.$("[data-view] .empty").textContent, "This network doesn't support getBlocks, so recent blocks can't be listed. Search for a transaction or address instead.");
});

test("a live chain with no lines yet says the first is coming", async () => {
  const answer = network({ getSlot: 1, getMultipleAccounts: { value: [null] }, getSignaturesForAddress: [], getBlocks: [] }, info());

  const page = await openExplorer({ query: "?network=live", answer });

  assert.deepEqual([page.$("[data-view] .now__text").textContent, page.$("[data-view] .empty").textContent], ["The first line on this chain is about to be written.", "The first line on this chain is being written."]);
});

async function search(typed) {
  const page = await openExplorer({ answer: down });
  page.$("[data-search]").elements.namedItem("q").value = typed;
  page.fire(page.$("[data-search]"), "submit");
  return page;
}

const searches = [
  ["a block number written with separators opens the block", " #1,234_567 ", "#/block/1234567"],
  ["a pasted explorer link opens its transaction", `https://solscan.io/tx/${SIGNATURE}?cluster=devnet`, `#/tx/${SIGNATURE}`],
  ["a quoted address opens the address", `"${ADDRESS}"`, `#/address/${ADDRESS}`],
];
for (const [name, typed, expected] of searches) {
  test(name, async () => {
    const page = await search(typed);

    assert.equal(page.window.location.hash, expected);
  });
}

test("a search that is none of the three asks for one of them", async () => {
  const page = await search("hello");

  assert.equal(page.view(), "Enter a block number, a transaction signature or an address.");
});
