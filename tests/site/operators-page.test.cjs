"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const J = require("../../apps/site/operators/join.js");

const JOBS = [
  { write: true, check: false },
  { write: false, check: true },
  { write: true, check: true },
];
const every = () => JOBS.flatMap((jobs) => J.computers.flatMap((computer) => [false, true].map((background) => ({ ...jobs, computer, background }))));

test("the setup is written for each of the three computers", () => {
  assert.deepEqual(J.computers, ["windows", "mac", "linux"]);
  const opening = (computer) => J.prompt({ write: true, check: false, computer, background: false }).split("\n")[0];
  assert.match(opening("windows"), /^Set up this Windows PC .* Use PowerShell\./);
  assert.match(opening("mac"), /^Set up this Mac .* Use the Terminal app\./);
  assert.match(opening("linux"), /^Set up this Linux machine .* Use a terminal\./);
});

test("every setup gets the release for its computer, checks its sha256, and builds from the code only without one", () => {
  const archive = { windows: "windows-x86_64.zip", mac: "macos-arm64.tar.gz", linux: "linux-x86_64.tar.gz" };
  for (const choice of every()) {
    const text = J.prompt(choice);
    assert.ok(text.includes("https://github.com/NeuronNetwork-AI/neuron-network/releases/latest"), `${JSON.stringify(choice)}: the releases page`);
    assert.ok(text.includes(archive[choice.computer]), `${JSON.stringify(choice)}: its own download`);
    assert.match(text, /sha256/);
    assert.match(text, /If that page has no such download, build the program from the code instead/);
    assert.ok(text.indexOf("releases/latest") < text.indexOf("cargo build"), `${JSON.stringify(choice)}: the download comes first`);
  }
});

test("only the jobs chosen are in the setup", () => {
  for (const choice of every()) {
    const text = J.prompt(choice);
    assert.equal(text.includes(" write --for https://neuronnetwork.dev"), choice.write, `${JSON.stringify(choice)}: writing answers`);
    assert.equal(text.includes("neuron-node link"), choice.write, `${JSON.stringify(choice)}: linking a wallet`);
    assert.equal(text.includes(" follow --from https://neuronnetwork.dev --chain-id 1 --accept-upgrades"), choice.check, `${JSON.stringify(choice)}: checking the chain`);
  }
});

test("both jobs keep their copies in different folders", () => {
  for (const computer of J.computers) {
    const text = J.prompt({ write: true, check: true, computer, background: false });
    const dirs = [...text.matchAll(/--data-dir (\S+)/g)].map((m) => m[1]);
    assert.equal(dirs.length, 2, computer);
    assert.notEqual(dirs[0], dirs[1], computer);
  }
});

test("keeping it running uses each computer's own way of running a program in the background", () => {
  const way = { windows: /Task Scheduler/, mac: /launchd/, linux: /systemd/ };
  for (const choice of every()) {
    const text = J.prompt(choice);
    assert.equal(way[choice.computer].test(text), choice.background, `${JSON.stringify(choice)}`);
    assert.equal(/Leave (it|both commands) running/.test(text), !choice.background, `${JSON.stringify(choice)}`);
  }
});

test("writing answers asks for the card's driver, and checking the chain doesn't", () => {
  const card = /needs the graphics card's|needs an Apple chip/;
  assert.match(J.prompt({ write: true, check: false, computer: "linux", background: false }), /libvulkan1/);
  for (const computer of J.computers) {
    assert.match(J.prompt({ write: true, check: false, computer, background: false }), card, computer);
    assert.doesNotMatch(J.prompt({ write: false, check: true, computer, background: false }), card, computer);
  }
});

const L = require("../../apps/site/operators/list.js");
const writer = (key, written, out = false, cards = 0) => ({ key, written, late: 0, wrong: out ? 3 : 0, out, cards });
const checker = (key, active) => ({ key, active, first: "2026-12-18T00:00:00Z", last: "2026-12-21T00:00:00Z", slot: 10, checked: 9, agrees: true, disagrees: null, solana: null });

test("one list holds the machines that write answers and the nodes that check the chain, the ones working now first", () => {
  const data = { count: 2, active: 1, reports: 7, list: [checker("c-quiet", false), checker("c-on", true)], writers: [writer("w-on", 5), writer("w-out", 2, true)] };
  const rows = L.rows(data);
  assert.deepEqual(rows.map((r) => [r.key, r.job, r.working]), [
    ["w-on", "writes", true],
    ["c-on", "checks", true],
    ["w-out", "writes", false],
    ["c-quiet", "checks", false],
  ]);
});

test("the counters add both jobs together and count every answer written", () => {
  const data = { count: 40, active: 3, reports: 1200, list: [checker("c", true)], writers: [writer("a", 10, false, 4), writer("b", 32, true, 1)] };
  assert.deepEqual(L.counters(data), { operators: 42, joining: 0, answers: 42, reports: 1200 });
  assert.deepEqual(L.counters({ count: 0, active: 0, reports: 0, list: [] }), { operators: 0, joining: 0, answers: 0, reports: 0 });
});

test("a machine reconnecting after a restart stays with the working ones and still counts as an operator", () => {
  const away = { ...checker("c-away", false), reconnecting: true };
  const data = { count: 2, active: 0, reports: 9, list: [checker("c-quiet", false), away], writers: [{ ...writer("w-away", 5), reconnecting: true }, writer("w-on", 3)] };
  assert.deepEqual(L.rows(data).map((r) => [r.key, r.working, r.reconnecting]), [
    ["w-away", true, true],
    ["w-on", true, false],
    ["c-away", true, true],
    ["c-quiet", false, false],
  ]);
  assert.equal(L.counters(data).operators, 4);
});

test("one machine with many cards is one operator, with its cards on its row", () => {
  const rows = L.rows({ count: 0, active: 0, reports: 0, list: [], writers: [writer("rig", 900, false, 8)] });
  assert.deepEqual(rows.map((r) => [r.key, r.cards]), [["rig", 8]]);
  assert.equal(L.rows({ count: 0, active: 0, reports: 0, list: [], writers: [{ key: "old", written: 1, late: 0, wrong: 0, out: false }] })[0].cards, 0);
});

test("a machine's GPUs show with their memory in whole GB, shared on a machine whose cards share its memory, and without brackets when it doesn't say", () => {
  const GB = 2 ** 30;
  const [rig, mac, old] = L.rows({
    count: 0,
    active: 0,
    reports: 0,
    list: [],
    writers: [
      { ...writer("rig", 3, false, 3), cardBytes: 35.8 * GB },
      { ...writer("mac", 2, false, 1), cardBytes: 24 * GB, shared: true },
      writer("old", 1, false, 3),
    ],
  });
  assert.equal(L.cardsText(rig), "3 GPUs (36 GB)");
  assert.equal(L.cardsFact(rig), "3 (36 GB), as the machine says");
  assert.equal(L.cardsText(mac), "1 GPU (24 GB shared)");
  assert.equal(L.cardsFact(mac), "1 (24 GB shared), as the machine says");
  assert.equal(L.cardsText(old), "3 GPUs");
  assert.equal(L.cardsFact(old), "3, as the machine says");
});

test("machines joining come after the ones working, and are counted apart from the operators", () => {
  const data = { count: 1, active: 1, reports: 3, list: [checker("c-on", true), checker("c-quiet", false)], writers: [], pending: [{ key: "j1", job: "writes", since: null, step: "asked" }, { key: "j2", job: "checks", since: "2026-12-22T00:00:00Z", matched: 1, needs: 3 }] };
  assert.deepEqual(L.rows(data).map((r) => [r.key, Boolean(r.pending)]), [["c-on", false], ["j1", true], ["j2", true], ["c-quiet", false]]);
  assert.equal(L.counters(data).operators, 1);
  assert.equal(L.counters(data).joining, 2);
});

test("a server that lends no work gives a list of checking nodes only", () => {
  const rows = L.rows({ count: 1, active: 1, reports: 3, list: [checker("c", true)], writers: null });
  assert.deepEqual(rows.map((r) => r.job), ["checks"]);
});

test("the list is shown in pages of 25, and a page past either end shows the nearest one", () => {
  const all = Array.from({ length: 60 }, (_, i) => ({ key: `k${i}` }));
  assert.equal(L.PAGE, 25);
  assert.deepEqual(L.page(all, 1).rows.map((r) => r.key).slice(0, 2), ["k0", "k1"]);
  assert.deepEqual([L.page(all, 3).rows.length, L.page(all, 3).at, L.page(all, 3).pages], [10, 3, 3]);
  assert.equal(L.page(all, 9).at, 3);
  assert.equal(L.page(all, 0).at, 1);
  assert.deepEqual([L.page([], 1).rows, L.page([], 1).pages], [[], 1]);
});

const H = require("../../apps/site/operators/hosting.js");

test("the write command hosts every model without --models, and only the ones picked with it", () => {
  const base = "./neuron-node write --for https://neuronnetwork.dev --data-dir ~/neuron-operator";
  assert.equal(H.command(base, ["A", "B"], ["A", "B"]), base);
  assert.equal(H.command(base, ["B"], ["A", "B"]), `${base} --models B`);
  assert.equal(H.command(base, ["A", "C"], ["A", "B", "C"]), `${base} --models A,C`);
});

test("a wallet's minimum is any NEURON, a dollar amount, or a dollar amount from a time to come", () => {
  const from = "2026-12-22T14:00:00.000Z";
  const rule = "Hold $50 of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops.";
  assert.equal(H.minimum({}, 0), "Any amount counts.");
  assert.equal(H.minimum({ minUsd: 50, minFrom: null }, 0), rule);
  assert.equal(H.minimum({ minUsd: 50, minFrom: from }, Date.parse(from) - 1), "From 22 Dec, 14:00 UTC, hold $50 of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops. Until then any amount counts.");
  assert.equal(H.minimum({ minUsd: 50, minFrom: from }, Date.parse(from)), rule);
  assert.equal(H.minimum({ minUsd: 12.5, minFrom: null }, 0), rule.replace("$50", "$12.50"));
});

test("a download's size reads in megabytes, or gigabytes from one", () => {
  assert.equal(H.size(365666711), "366 MB");
  assert.equal(H.size(4035751933), "4.0 GB");
  assert.equal(H.size(1000), "1 MB");
});

test("a checking node's result says when it is the odd one out, with the block and how many others got ours", () => {
  const base = { agrees: true, disagrees: 4981, slot: 4990, verdict: null };
  assert.deepEqual(L.result({ ...base, verdict: { slot: 4981, kind: "odd", agree: 2 } }), { text: "Odd one out", kind: "differs", block: 4981, note: "2 other nodes got ours" });
  assert.equal(L.result({ ...base, verdict: { slot: 4981, kind: "odd", agree: 1 } }).note, "1 other node got ours");
  assert.deepEqual(L.result({ ...base, verdict: { slot: 4981, kind: "shared" } }), { text: "Says it differs", kind: "differs", block: 4981, note: "other nodes say so too" });
  assert.deepEqual(L.result({ ...base, verdict: { slot: 4981, kind: "alone" } }), { text: "Says it differs", kind: "differs", block: 4981, note: "not confirmed" });
  assert.deepEqual(L.result({ agrees: true, disagrees: null, slot: 4990, verdict: null }), { text: "Same as ours", kind: "same", block: 4990 });
});

test("a machine that can't check says why, apart from a block that differs", () => {
  const base = { agrees: true, disagrees: null, slot: 4990, verdict: null };
  const saying = (reason) => ({ text: "Can't check here", kind: "unable", block: 4991, note: reason });
  const resultFor = (reason) => L.result({ ...base, fault: { reason, slot: 4991 } });

  assert.deepEqual(resultFor("model-file"), saying("it can't read the model's file"));
  assert.deepEqual(resultFor("model-refused"), saying("the model's file doesn't load"));
  assert.deepEqual(resultFor("no-card"), saying("no card could start the model"));
  assert.deepEqual(resultFor("engine"), saying("the model stopped with an error"));
  assert.deepEqual(resultFor("constructor"), saying("something is wrong on that machine"));
  assert.equal(L.result({ ...base, agrees: false, fault: { reason: "engine", slot: 4991 } }).kind, "differs");
});

test("the info box lists the blocks where a node was the odd one out, and when it comes off the list", () => {
  assert.equal(L.oddText({ odd: { at: [], after: 3 } }), null);
  assert.equal(L.oddText({}), null);
  assert.equal(L.oddText({ odd: { at: [4981], after: 3 } }), "At block 4,981. A node is taken off the list at 3 blocks.");
  assert.equal(L.oddText({ odd: { at: [4981, 5002], after: 1 } }), "At blocks 4,981, 5,002. A node is taken off the list at 1 block.");
});

test("a checker without room for a model shows which models' answers it takes as recorded, by name", () => {
  const small = "8fZ3mJ4tJ9Q2mM6Lr3B1oNqgk7kU3vW5aD2sXyHcE1pT";
  const large = "4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM";
  const unnamed = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
  const models = [
    { address: small, name: "SmolLM2 360M" },
    { address: large, name: "Qwen3 4B" },
  ];
  const answers = { mode: "picked", from: 1100, seen: 400, run: 20, recorded: [large] };
  assert.equal(L.recordedText(answers, models), "takes Qwen3 4B answers as recorded");
  assert.equal(L.modelsText(answers, models), "checks SmolLM2 360M answers, takes Qwen3 4B answers as recorded");

  // A model the page has no name for shows by its shortened address, and without the chain's
  // models the info box says only what it takes as recorded.
  assert.equal(L.modelsText({ ...answers, recorded: [large, unnamed] }, models), "checks SmolLM2 360M answers, takes Qwen3 4B and 9xQe…VFin answers as recorded");
  assert.equal(L.modelsText(answers, []), "takes 4uQe…iofM answers as recorded");
  assert.equal(L.modelsText({ ...answers, recorded: [small, large] }, models), "takes SmolLM2 360M and Qwen3 4B answers as recorded");

  // The answers it took as recorded are counted apart from the share it checked, and still said
  // after a start where the model fits again.
  assert.equal(L.modelsText({ ...answers, taken: 1250 }, models), "checks SmolLM2 360M answers, takes Qwen3 4B answers as recorded (1,250 answers so far)");
  assert.equal(L.modelsText({ ...answers, recorded: [], taken: 1 }, models), "took 1 answer as recorded before, for want of memory");
  assert.equal(L.recordedText({ ...answers, recorded: [], taken: 1 }, models), null);

  // A checker that runs every model's answers, or an older report, says nothing of models.
  for (const none of [{ ...answers, recorded: [] }, { ...answers, recorded: [], taken: 0 },{ mode: "all", from: 1100, seen: 7, run: 7 }, { checked: true, from: 1100 }, null]) {
    assert.equal(L.recordedText(none, models), null, JSON.stringify(none));
    assert.equal(L.modelsText(none, models), null, JSON.stringify(none));
  }
});
