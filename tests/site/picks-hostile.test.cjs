const test = require("node:test");
const assert = require("node:assert/strict");
const { reply } = require("./page.cjs");
const { fakeWallet } = require("./fake-wallet.cjs");
const { connect, line, mark, openPicks, reading, send, server, sheet } = require("./picks-page.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';
const images = (page) => page.$$("img").length;
const dealing = (lines) => ({ answer: server({ deal: () => reply(200, sheet(lines)) }) });
const speaker = { name: HOSTILE, line: HOSTILE };

test("markup in the line's speaker, words, question and exact words is shown as text", async () => {
  const page = await reading(dealing([line(1, { ...speaker, question: HOSTILE, exact: HOSTILE })]));

  assert.deepEqual(
    [page.$("[data-line] .s__who").textContent, page.$("[data-line] .s__body").textContent, page.$("[data-question]").textContent, page.$("[data-exact]").textContent, images(page)],
    [HOSTILE, `"${HOSTILE}"`, HOSTILE, HOSTILE, 0],
  );
});

test("markup in the story before the line is shown as text", async () => {
  const page = await reading(dealing([line(1, { before: [line(0, speaker)] })]));

  assert.deepEqual([page.$("[data-before] .s__who").textContent, page.$("[data-before] .s__body").textContent, images(page)], [HOSTILE, `"${HOSTILE}"`, 0]);
});

test("markup in who spoke a line adds nothing to the line's styling", async () => {
  const page = await reading(dealing([line(1, { who: HOSTILE })]));

  assert.deepEqual([page.$("[data-line]").className, images(page)], ["s s--big w-narrator", 0]);
});

test("markup in the lines up for review is shown as text", async () => {
  const page = await reading(dealing([line(1, speaker)]));

  await mark(page, "good");

  assert.deepEqual([page.$("[data-review] .review__line").textContent, images(page)], [`${HOSTILE}: "${HOSTILE}"`, 0]);
});

const refusals = [
  ["markup in why no lines were dealt is shown as text", { deal: () => reply(409, { message: HOSTILE }) }, "[data-note]", []],
  ["markup in why the picks were refused is shown as text", { check: () => reply(400, { message: HOSTILE }) }, "[data-review-note]", ["good", "good"]],
  ["markup in why the signed picks were refused is shown as text", { send: () => reply(400, { message: HOSTILE }) }, "[data-review-note]", ["good", "good"]],
  ["markup in why the lines timed out is shown as text", { check: () => reply(409, { error: "sheet", message: HOSTILE }) }, "[data-note]", ["good", "good"]],
];
for (const [name, routes, where, picks] of refusals) {
  test(name, async () => {
    const page = await reading({ answer: server(routes) });
    await mark(page, ...picks);

    if (picks.length) await send(page);

    assert.deepEqual([page.$(where).textContent, images(page)], [HOSTILE, 0]);
  });
}

test("markup in a wallet's name is shown as text in the list to pick from", async () => {
  const page = await openPicks({ wallets: [fakeWallet(), fakeWallet({ name: HOSTILE })] });

  await connect(page);

  assert.deepEqual([page.$$("[data-wallets] button").map((b) => b.textContent), images(page)], [["Testwallet", HOSTILE], 0]);
});
