import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";

const page = fs.readFileSync(path.join(import.meta.dirname, "../../../apps/site/docs/ask-a-model.html"), "utf8");
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

test("the docs page shows examples/first-question.cjs exactly", () => {
  const example = fs.readFileSync(path.join(import.meta.dirname, "../examples/first-question.cjs"), "utf8").trimEnd();
  assert.ok(page.includes(escape(example)), "the example on the page differs from the file");
});

test("the docs page tells how to install, get test funds and what each error means", () => {
  assert.match(page, /npm install \.\/packages\/lane-client/);
  assert.match(page, /requestAirdrop|airdrop/);
  for (const code of ["no-such-model", "not-enough-funds", "question-too-long", "chain-unreachable"]) assert.ok(page.includes(code), code);
});

test("the docs page names the oldest Node.js the package runs on", () => {
  const { engines } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../package.json"), "utf8"));
  const [, oldest] = /^\^(\d+\.\d+)\.0 /.exec(engines.node) ?? [];
  assert.ok(oldest);
  assert.ok(page.includes(`Node.js ${oldest} or newer`));
});

test("the docs menu lists the page", () => {
  assert.match(fs.readFileSync(path.join(import.meta.dirname, "../../../apps/site/docs/docs.js"), "utf8"), /ask-a-model\.html/);
});

test("the package is private to this repository: nothing in it publishes to a registry", () => {
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../package.json"), "utf8")).private, true);
});
