"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { approvedMachines } = require("./machines.cjs");

const key = () => Keypair.generate().publicKey.toBase58();

function listFile(t, said) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "approved-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "approved.json");
  fs.writeFileSync(file, typeof said === "string" ? said : JSON.stringify(said));
  return file;
}

test("the machines the team approved are the keys the file lists", (t) => {
  const [a, b] = [key(), key()];
  const approved = approvedMachines(listFile(t, { machines: [a, b, a] }));
  assert.deepEqual([...approved()].sort(), [a, b].sort());
});

test("a key the team adds counts from the next look, without a restart", (t) => {
  const [a, b] = [key(), key()];
  const file = listFile(t, { machines: [a] });
  const approved = approvedMachines(file);
  assert.deepEqual([...approved()], [a]);
  fs.writeFileSync(file, JSON.stringify({ machines: [a, b] }));
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(file, later, later);
  assert.deepEqual([...approved()].sort(), [a, b].sort());
});

test("an empty list approves nobody", (t) => {
  assert.equal(approvedMachines(listFile(t, { machines: [] }))().size, 0);
});

test("a file that lists something other than keys is refused, naming what is wrong", (t) => {
  for (const word of ["someone", 7, null, "0OIl".repeat(10)]) {
    const approved = approvedMachines(listFile(t, { machines: [key(), word] }));
    assert.throws(approved, /isn't a machine's key/, String(word));
  }
});

test("a file in another shape, or one that can't be read, is refused rather than read as nobody", (t) => {
  for (const said of [[key()], { keys: [key()] }, "not json", "null"]) {
    assert.throws(approvedMachines(listFile(t, said)), Error, JSON.stringify(said));
  }
  assert.throws(approvedMachines(path.join(os.tmpdir(), "no-such-dir-here", "approved.json")), /ENOENT/);
});
