const test = require("node:test");
const assert = require("node:assert/strict");
const { loadPage, reply } = require("./page.cjs");

async function ask(answer, key = "  MachineKey111  ") {
  const page = loadPage({
    html: "operators/index.html",
    scripts: ["operators/cards.js"],
    url: "https://neuronnetwork.dev/operators/",
    fetch: answer,
  });
  page.$("#status-key").value = key;
  page.fire(page.$("[data-status]"), "submit");
  await page.settle();
  return { page, said: page.$("[data-status-answer]").textContent };
}
const answers = (status, body) => () => reply(status, body);

test("the check asks about the address with the spaces around it removed", async () => {
  const { page } = await ask(answers(200, { state: "invited" }), "  a b&c=1  ");

  assert.deepEqual(page.requests.map((r) => r.url), ["/feed/operators/status?key=a%20b%26c%3D1"]);
});

const cases = [
  ["a machine that was let in is told it takes work", 200, { state: "invited" }, "Let in. Your machine takes work by itself now."],
  ["a machine still waiting is told to leave it running", 200, { state: "waiting" }, "Waiting. The team has your request and hasn't let the machine in yet. Leave it running."],
  ["an address that never asked is told so", 200, { state: "unknown" }, "Not known. This address hasn't asked to join. Start the machine, and check that it can reach neuronnetwork.dev."],
  ["a state the page has never heard of is not guessed at", 200, { state: "banned" }, "The check gave an answer this page doesn't know."],
  ["an answer that isn't JSON is not guessed at", 200, "<html>gateway</html>", "The check gave an answer this page doesn't know."],
  ["a refused address is explained", 400, {}, "That isn't a machine's address. It is the one the program prints on its first start."],
  ["too many checks asks the reader to wait", 429, {}, "Too many checks. Try again in a few seconds."],
  ["a server that is down says requests aren't taken", 503, {}, "Requests to join aren't being taken here right now."],
];
for (const [name, status, body, expected] of cases) {
  test(name, async () => {
    const { said } = await ask(answers(status, body));

    assert.equal(said, expected);
  });
}

test("a check that can't reach the server says so", async () => {
  const { said } = await ask(() => Promise.reject(new TypeError("fetch failed")));

  assert.equal(said, "The check didn't get through. Try again in a moment.");
});

test("the answer is shown once the form is sent", async () => {
  const { page } = await ask(answers(200, { state: "invited" }));

  assert.equal(page.$("[data-status-answer]").hidden, false);
});
