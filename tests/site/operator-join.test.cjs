const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage } = require("./page.cjs");

function opened({ platform = "MacIntel", refusesCopy = false } = {}) {
  const copied = [];
  const writeText = async (text) => {
    if (refusesCopy) throw new Error("NotAllowedError");
    copied.push(text);
  };
  const page = loadPage({
    html: "operators/index.html",
    scripts: ["operators/join.js"],
    url: "https://neuronnetwork.dev/operators/",
    globals: { navigator: { platform, clipboard: { writeText } } },
  });
  page.$("[data-join-open]").click();
  return { ...page, copied };
}
const setup = (page) => page.$("[data-join-prompt]").textContent;
function choose(page, name, on) {
  page.$(`[data-join-form] [name="${name}"]`).checked = on;
  page.fire(page.$("[data-join-form]"), "change");
}
function chooseComputer(page, computer) {
  for (const radio of page.$$('[data-join-form] [name="computer"]')) radio.checked = radio.value === computer;
  page.fire(page.$("[data-join-form]"), "change");
}

const platforms = [["Win32", "Windows PC"], ["MacIntel", "Mac"], ["Linux x86_64", "Linux machine"], ["", "Linux machine"]];
for (const [platform, noun] of platforms) {
  test(`on a browser that says "${platform}", the setup starts out for a ${noun}`, () => {
    const page = opened({ platform });

    assert.equal(page.$("[data-join]").open, true);
    assert.ok(setup(page).startsWith(`Set up this ${noun} to write Neuron Network's answers on its graphics card. `), setup(page).slice(0, 90));
  });
}

test("with no job chosen there is no setup, nothing to copy, and the reader is told to choose", () => {
  const page = opened();
  const before = page.$("[data-join-note]").hidden;

  choose(page, "write", false);

  assert.deepEqual([before, page.$("[data-join-note]").hidden, page.$("[data-join-copy]").disabled, setup(page)], [true, false, true, ""]);
});

test("choosing a job again brings the setup and the copy button back", () => {
  const page = opened();
  choose(page, "write", false);

  choose(page, "check", true);

  assert.deepEqual([page.$("[data-join-note]").hidden, page.$("[data-join-copy]").disabled], [true, false]);
  assert.match(setup(page), /^Set up this Mac to keep a copy of Neuron Network's chain and check it\. /);
});

test("closed and opened again, the choice of computer is kept", () => {
  const page = opened({ platform: "Win32" });
  chooseComputer(page, "linux");
  page.$("[data-join-close]").click();
  const closed = page.$("[data-join]").open;

  page.$("[data-join-open]").click();

  assert.deepEqual([closed, page.$("[data-join]").open], [false, true]);
  assert.match(setup(page), /^Set up this Linux machine /);
});

test("a click beside the window closes it, and a click inside doesn't", () => {
  const page = opened();
  page.$("[data-join-prompt]").click();
  const afterInside = page.$("[data-join]").open;

  page.$("[data-join]").click();

  assert.deepEqual([afterInside, page.$("[data-join]").open], [true, false]);
});

test("copying puts the setup shown on the clipboard and says so", async () => {
  const page = opened();

  page.$("[data-join-copy]").click();
  await page.settle();

  assert.deepEqual(page.copied, [setup(page)]);
  assert.equal(page.$("[data-join-copy]").textContent, "Copied");
});

test("a browser that refuses to copy tells the reader to select it", async () => {
  const page = opened({ refusesCopy: true });

  page.$("[data-join-copy]").click();
  await page.settle();

  assert.equal(page.$("[data-join-copy]").textContent, "Select it and copy");
});
