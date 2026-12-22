const test = require("node:test");
const assert = require("node:assert/strict");
const { reply } = require("./page.cjs");
const { fakeWallet } = require("./fake-wallet.cjs");
const { line, mark, openPicks, reading, send, server, sheet } = require("./picks-page.cjs");

const note = (page) => page.$("[data-note]").textContent;
const posts = (page) => page.requests.filter((r) => r.options.method === "POST").length;
const marks = (page) => page.$$("[data-review] .review__pick").map((n) => n.textContent);
const shown = (page) => page.$$("[data-panel]").filter((p) => !p.hidden).map((p) => p.dataset.panel);
const down = () => Promise.reject(new TypeError("down"));
const unanswered = "The server didn't answer, so picks can't start yet. Try again";

const starts = [
  ["a server that can't be reached offers to try again", down, unanswered],
  ["a server that answers with an error offers to try again", () => reply(500, {}), unanswered],
  ["a server that answers something that isn't JSON offers to try again", () => reply(200, "<html>"), unanswered],
  ["a server that isn't taking picks says picks aren't open", () => reply(200, {}), "Picks aren't open right now. You can still watch the story being written."],
];
for (const [name, info, expected] of starts) {
  test(name, async () => {
    const page = await openPicks({ answer: server({ info }) });

    assert.deepEqual([note(page), page.$("[data-connect]").disabled], [expected, true]);
  });
}

test("trying again after the server answers opens picks", async () => {
  const answers = [reply(500, {}), reply(200, { picks: { sheets: 3, wallets: 2 } })];
  const page = await openPicks({ answer: server({ info: () => answers.shift() }) });

  page.$(".again").click();
  await page.settle();

  assert.deepEqual([page.$("[data-connect]").disabled, page.$("[data-counts]").textContent], [false, "Readers have sent 3 sets of ten from 2 wallets."]);
});

const deals = [
  ["lines that can't be fetched leave the reader at the start with a reason", down],
  ["lines answered with something that isn't JSON leave the reader at the start with a reason", () => reply(200, "<html>")],
  ["an answer with no lines and no reason leaves the reader at the start with a reason", () => reply(200, {})],
];
for (const [name, deal] of deals) {
  test(name, async () => {
    const page = await reading({ answer: server({ deal }) });

    assert.deepEqual([shown(page), note(page).startsWith("Picks aren't being taken right now.")], [["start"], true]);
  });
}

const kept = [
  ["picks kept from before a reload are still marked", '["good","not sure"]', ["Good", "Not sure"]],
  ["kept picks that aren't picks are dropped", '["great","not good"]', null],
  ["kept picks for more lines than were dealt are dropped", '["good","good","good"]', null],
  ["kept picks that aren't JSON are dropped", "not json", null],
];
for (const [name, saved, expected] of kept) {
  test(name, async () => {
    const page = await reading({ session: { "picks:s1": saved } });

    assert.deepEqual(expected ? marks(page) : [shown(page), page.$("[data-read-count]").textContent], expected ?? [["read"], "Line 1 of 2"]);
  });
}

test("a wallet that doesn't sign sends no picks", async () => {
  const page = await reading({ wallets: [fakeWallet({ signs: () => new Uint8Array([0]) })] });
  await mark(page, "good", "good");

  await send(page);

  assert.deepEqual([page.$("[data-review-note]").textContent, posts(page)], ["Nothing was sent, because the wallet didn't sign your picks.", 2]);
});

test("picks the server can't be reached for stay ready to send again", async () => {
  const page = await reading({ answer: server({ check: down }) });
  await mark(page, "good", "not good");

  await send(page);

  assert.deepEqual([page.$("[data-review-note]").textContent, page.$("[data-send]").disabled, marks(page)], ["Picks aren't being taken right now. Try again in a minute.", false, ["Good", "Not good"]]);
});

test("sending twice before the first answer sends one set", async () => {
  const page = await reading();
  await mark(page, "good", "good");

  page.$("[data-send]").click();
  page.$("[data-send]").click();
  await page.settle();

  assert.equal(posts(page), 3);
});

test("accepted picks are thanked for and the reader's kept picks are cleared", async () => {
  const page = await reading();
  await mark(page, "good", "good");

  await send(page);

  assert.deepEqual([shown(page), page.$("[data-done-text]").textContent, page.window.sessionStorage.getItem("picks:s1")], [["done"], "Your ten picks are in the public log, signed by 7xKp…3fQz. See the log.", null]);
});

test("lines held too long send the reader back to the start", async () => {
  const page = await reading({ answer: server({ check: () => reply(409, { error: "sheet" }) }) });
  await mark(page, "good", "good");

  await send(page);

  assert.deepEqual([shown(page), note(page)], [["start"], "Those lines have timed out. Start again with ten new ones."]);
});

test("narration is shown under the narrator without quote marks", async () => {
  const page = await reading({ answer: server({ deal: () => reply(200, sheet([line(1, { kind: "narration", line: "Night fell." })])) }) });

  assert.deepEqual([page.$("[data-line] .s__who").textContent, page.$("[data-line] .s__body").textContent], ["Narrator", "Night fell."]);
});
