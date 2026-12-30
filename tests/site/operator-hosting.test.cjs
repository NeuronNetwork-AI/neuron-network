const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage, reply } = require("./page.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';
const SMALL = { address: "SmallAddress", name: "SmolLM2", bytes: 365_666_711 };
const LARGE = { address: "LargeAddress", name: "Qwen3 4B", bytes: 4_035_751_933 };
const LINUX = "./neuron-node write --for https://neuronnetwork.dev --data-dir ~/neuron-operator";

async function opened({ models = () => reply(200, { models: [SMALL, LARGE] }), chat = () => reply(404, {}), url = "https://neuronnetwork.dev/operators/" } = {}) {
  const copied = [];
  const answers = { "/feed/models": models, "/feed/chat": chat };
  const page = loadPage({
    html: "operators/index.html",
    scripts: ["operators/list.js", "operators/cards.js", "operators/operators.js", "operators/hosting.js"],
    url,
    fetch: (address) => (answers[address.replace("http://127.0.0.1:4174", "")] ?? (() => reply(503, {})))(),
    globals: { navigator: { clipboard: { writeText: async (text) => copied.push(text) } } },
  });
  await page.settle();
  const boxes = () => page.$$("[data-pick-list] input");
  const unpick = (n) => {
    boxes()[n].checked = false;
    page.fire(boxes()[n], "change");
  };
  const writeCommand = () => page.$('[data-os="linux"] [data-write]');
  return { ...page, copied, boxes, unpick, writeCommand };
}

test("with every model picked, the choice shows and the command names them all", async () => {
  const page = await opened();

  assert.deepEqual([page.$("[data-pick]").hidden, page.boxes().map((b) => b.checked), page.writeCommand().textContent], [false, [true, true], `${LINUX} --models SmallAddress,LargeAddress`]);
  assert.deepEqual(page.$$("[data-pick-list] label").map((l) => l.textContent), ["SmolLM2366 MB download", "Qwen3 4B4.0 GB download"]);
});

test("unpicking a model leaves only the others in the write command of every system, and the check command alone", async () => {
  const page = await opened();
  const checking = page.$$('[data-os="linux"] [data-cmd]')[1].textContent;

  page.unpick(1);

  const commands = page.$$("[data-write]").map((c) => c.textContent);
  assert.equal(commands.length, 3);
  assert.deepEqual(commands.filter((c) => !c.endsWith(" --models SmallAddress")), []);
  assert.equal(page.$$('[data-os="linux"] [data-cmd]')[1].textContent, checking);
});

test("picking a model again puts it back in the command", async () => {
  const page = await opened();
  page.unpick(0);

  page.boxes()[0].checked = true;
  page.fire(page.boxes()[0], "change");

  assert.equal(page.writeCommand().textContent, `${LINUX} --models SmallAddress,LargeAddress`);
});

test("the last model picked can't be unpicked, and the page says why until another is", async () => {
  const page = await opened();
  page.unpick(0);

  page.unpick(1);
  const refused = [page.boxes()[1].checked, page.$("[data-pick-note]").textContent, page.writeCommand().textContent];
  page.boxes()[0].checked = true;
  page.fire(page.boxes()[0], "change");

  assert.deepEqual(refused, [true, "A machine hosts at least one model.", `${LINUX} --models LargeAddress`]);
  assert.equal(page.$("[data-pick-note]").textContent, "");
});

test("copying takes the command for the models picked", async () => {
  const page = await opened();
  page.unpick(0);

  page.writeCommand().closest(".cmd").querySelector("[data-copy-card]").click();
  await page.settle();

  assert.deepEqual(page.copied, [`${LINUX} --models LargeAddress`]);
});

test("on your own computer the models are added to the command for your own chain", async () => {
  const page = await opened({ url: "http://localhost:4173/operators/" });

  page.unpick(1);

  assert.ok(page.requests.some((r) => r.url === "http://127.0.0.1:4174/feed/models"));
  assert.equal(page.writeCommand().textContent, "./neuron-node write --for http://127.0.0.1:4174 --data-dir ~/neuron-operator --models SmallAddress");
});

const noChoice = [
  ["one model", () => reply(200, { models: [SMALL] }), `${LINUX} --models SmallAddress`],
  ["one model that has an address", () => reply(200, { models: [SMALL, { name: "No address" }] }), `${LINUX} --models SmallAddress`],
  ["no list of models", () => reply(200, {}), LINUX],
  ["a server that is down", () => Promise.reject(new TypeError("down")), LINUX],
  ["an answer that isn't JSON", () => reply(200, "<html>"), LINUX],
];
for (const [what, models, command] of noChoice) {
  test(`with ${what} there is nothing to choose, and the command is still one to run`, async () => {
    const page = await opened({ models });

    assert.deepEqual([page.$("[data-pick]").hidden, page.writeCommand().textContent], [true, command]);
  });
}

test("a model whose size isn't known is listed without one", async () => {
  const page = await opened({ models: () => reply(200, { models: [SMALL, { ...LARGE, bytes: null }] }) });

  assert.equal(page.$$("[data-pick-list] label")[1].textContent, "Qwen3 4B");
});

test("markup in a model's name is shown as text", async () => {
  const page = await opened({ models: () => reply(200, { models: [SMALL, { ...LARGE, name: HOSTILE }] }) });

  assert.deepEqual([page.$$(".pick__name")[1].textContent, page.$$("[data-pick-list] img")], [HOSTILE, []]);
});

const minimumOf = (page) => page.$("[data-mine-min]").textContent;

test("linking a machine says what the wallet has to hold, by the holders' model's rule", async () => {
  const page = await opened({ chat: () => reply(200, { models: [{ id: "smol" }, { id: "big", holders: true, minUsd: 50 }] }) });

  assert.equal(minimumOf(page), "Hold $50 of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops.");
});

for (const [what, chat] of [["has no model for holders", () => reply(200, { models: [{ id: "smol" }] })], ["can't be reached", () => Promise.reject(new TypeError("down"))]]) {
  test(`while the terminal ${what}, linking a machine names no amount`, async () => {
    assert.equal(minimumOf(await opened({ chat })), "");
  });
}
