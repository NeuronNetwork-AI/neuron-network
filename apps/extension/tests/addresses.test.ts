import assert from "node:assert/strict";
import test from "node:test";
import { isPrivate, onlyOnce, pageAsked, pageAt } from "../src/addresses.ts";

const SITE = "https://neuron.test";

test("every address the private pages could be shown at counts as private", () => {
  for (const address of ["https://neuron.test/private/", "https://neuron.test/PRIVATE", "https://neuron.test/private/receipt/?a=1", "http://www.neuron.test/private/"]) assert.equal(isPrivate(address, SITE), true, address);
  for (const address of ["https://neuron.test/", "https://neuron.test/docs/private/", "https://notneuron.test/private/", "https://neuron.test.evil.test/private/"]) assert.equal(isPrivate(address, SITE), false, address);
});

test("only the site's private pages can be asked for, and anything else leads to the questions", () => {
  assert.equal(pageAsked("?page=/private/receipt/"), "/private/receipt/");
  assert.equal(pageAsked("?page=https://evil.test/"), "/private/");
  assert.equal(pageAsked(""), "/private/");
  assert.equal(pageAt("https://neuron.test/private/receipt/?checked=1"), "/private/receipt/");
  assert.equal(pageAt("https://neuron.test/private/other/"), "/private/");
});

test("each opening has an address nobody could guess", () => {
  const one = onlyOnce("/private/", SITE);

  assert.match(one, /^https:\/\/neuron\.test\/private\/\?checked=[0-9a-f-]{36}$/);
  assert.notEqual(one, onlyOnce("/private/", SITE));
});
