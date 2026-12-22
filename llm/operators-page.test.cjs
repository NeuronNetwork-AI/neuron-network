"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const J = require("../site/operators/join.js");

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
