const { loadPage, reply } = require("./page.cjs");

const node = (over = {}) => ({ key: "NodeKeyAAAAAAAAAAAAAAAAAAAAzzzz", first: "2026-12-01T12:00:00Z", last: "2026-12-20T11:55:00Z", active: true, reports: 4, slot: 5000, checked: 1200, agrees: true, disagrees: null, solana: 4000, answers: null, ...over });
const listOf = (list, over = {}) => ({ at: "2026-12-20T12:00:00Z", count: list.length, active: list.length, reports: 4, list, ...over });
const card = (over = {}) => ({ key: "AbcdEFGHijklMNOPqrstUVWXyz", written: 1200, late: 3, wrong: 2, out: false, ...over });
const listWith = (writers) => ({ at: "2026-12-20T12:00:00Z", count: 0, active: 0, reports: 0, list: [], writers });

async function open(answer) {
  const page = loadPage({ html: "operators/index.html", scripts: ["operators/list.js", "operators/operators.js"], url: "https://neuronnetwork.dev/operators/", fetch: answer });
  await page.settle();
  return page;
}

const showing = (...answers) => open(() => reply(200, listWith(answers.length > 1 ? answers.shift() : answers[0])));
const keys = (page) => page.$$("[data-rows] .key").map((key) => key.textContent);

module.exports = { node, listOf, card, open, showing, keys };
