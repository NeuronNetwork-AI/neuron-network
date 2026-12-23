const test = require("node:test");
const assert = require("node:assert/strict");
const { openCheckup, WALLET } = require("./checkup-page.cjs");
const { reply } = require("./page.cjs");

const NOT_AN_ADDRESS = "That isn't a Solana address. An address is 32 to 44 letters and numbers, with no 0, O, I or l.";
const refused = [
  ["an empty box asks for an address", "   ", "Paste a Solana address first."],
  ["31 characters are not an address", "1".repeat(31), NOT_AN_ADDRESS],
  ["an address holding markup is not sent", '<img src=x onerror="alert(1)">', NOT_AN_ADDRESS],
];
for (const [name, typed, expected] of refused) {
  test(name, async () => {
    const page = await openCheckup();

    await page.check(typed);

    assert.deepEqual([page.$("[data-status]").textContent, page.requests], [expected, []]);
  });
}

test("the address travels in the request's body and never in its path", async () => {
  const page = await openCheckup();

  await page.check(`  ${WALLET}  `);

  assert.deepEqual([page.requests[0].url, page.requests[0].options.body], ["/checkup/scan", '{"address":"Vote111111111111111111111111111111111111111"}']);
});

test("a whole address pasted into an empty box is checked at once", async () => {
  const page = await openCheckup();

  page.fire(page.$("[data-address]"), "paste", { clipboardData: { getData: () => ` ${WALLET}\n` } });
  await page.settle();

  assert.equal(page.requests.length, 1);
});

const failures = [
  ["the server's own reason is shown", () => reply(429, { error: "Too many checks." }), "Too many checks."],
  ["an answer that isn't JSON asks to try again", () => reply(200, "<html>"), "The check-up didn't answer. Try again in a moment."],
  ["a server that can't be reached asks to try again", () => Promise.reject(new TypeError("down")), "The check-up didn't answer. Try again in a moment."],
];
for (const [name, answer, expected] of failures) {
  test(name, async () => {
    const page = await openCheckup({ answer });

    await page.check();

    assert.deepEqual([page.$("[data-status]").textContent, page.$("[data-submit]").disabled], [expected, false]);
  });
}
