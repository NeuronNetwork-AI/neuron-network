const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage, reply } = require("./page.cjs");

function opened(url) {
  const copied = [];
  const page = loadPage({
    html: "operators/index.html",
    scripts: ["operators/list.js", "operators/cards.js", "operators/operators.js"],
    url,
    fetch: () => reply(503, {}),
    globals: { navigator: { clipboard: { writeText: async (text) => copied.push(text) } } },
  });
  return { ...page, copied };
}
const isOpen = (page) => page.$("#manual").open;
const checkCommand = (page) => page.$$('[data-os="linux"] [data-cmd]')[1];

test("the steps to set it up by hand start out closed", () => {
  assert.equal(isOpen(opened("https://neuronnetwork.dev/operators/")), false);
});

test("a link to the steps by hand opens them as the page loads", () => {
  assert.equal(isOpen(opened("https://neuronnetwork.dev/operators/#manual")), true);
});

test("following the link to the steps by hand on the page opens them", () => {
  const page = opened("https://neuronnetwork.dev/operators/");

  page.window.location.hash = "#manual";
  page.window.dispatchEvent({ type: "hashchange" });

  assert.equal(isOpen(page), true);
});

test("a link to another part of the page leaves the steps closed", () => {
  const page = opened("https://neuronnetwork.dev/operators/");

  page.window.location.hash = "#who-h";
  page.window.dispatchEvent({ type: "hashchange" });

  assert.equal(isOpen(page), false);
});

test("on the live site every command to run names the live site", () => {
  const page = opened("https://neuronnetwork.dev/operators/");

  const commands = page.$$("[data-cmd]").map((c) => c.textContent);

  assert.equal(commands.length, 6);
  assert.deepEqual(commands.filter((c) => !c.includes(" https://neuronnetwork.dev ")), []);
});

test("on your own computer every command to run follows your own chain", () => {
  const page = opened("http://localhost:4173/operators/");

  const commands = page.$$("[data-cmd]").map((c) => c.textContent);

  assert.equal(checkCommand(page).textContent, "./neuron-node follow --from http://127.0.0.1:4174 --accept-upgrades --data-dir ~/neuron-chain");
  assert.deepEqual(commands.filter((c) => c.includes("neuronnetwork.dev") || c.includes("--chain-id")), []);
});

test("copying a command on your own computer copies the one shown", async () => {
  const page = opened("http://localhost:4173/operators/");

  checkCommand(page).closest(".cmd").querySelector("[data-copy-card]").click();
  await page.settle();

  assert.deepEqual(page.copied, ["./neuron-node follow --from http://127.0.0.1:4174 --accept-upgrades --data-dir ~/neuron-chain"]);
});
