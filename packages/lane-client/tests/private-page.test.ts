import assert from "node:assert/strict";
import test from "node:test";
import { siteAnswering } from "../../private-question/tests/a-page-server.ts";
import { LaneError, readPrivatePage } from "../private/index.ts";

const PAGE = "<p>1</p>";
const FINGERPRINT = "16de9dfa12664d7331c84ac261051ef5ebe566d03dae3faf5e45825fb04bcdbc";
const NONE_REMOVED = new Set<string>();

const refusedAs = (code: string, words: RegExp) => (thrown: unknown) => thrown instanceof LaneError && thrown.code === code && words.test(thrown.message);

test("an app gets the very page that was checked, and what it may run", async (t) => {
  const site = await siteAnswering(t, (req, res) => res.end(req.url === "/private/" ? PAGE : ""));

  const page = await readPrivatePage({ site, rules: { versions: new Map([[1, new Set([FINGERPRINT])]]), removed: NONE_REMOVED }, version: 1 });

  assert.equal(page.html, PAGE);
  assert.equal(page.fingerprint, FINGERPRINT);
  assert.match(page.policy, /script-src 'none'/);
});

test("an app is given no page that was changed, removed, or approved only in a version it isn't on", async (t) => {
  const site = await siteAnswering(t, (_, res) => res.end(PAGE));
  const approved = new Map([[2, new Set([FINGERPRINT])]]);

  await assert.rejects(readPrivatePage({ site, rules: { versions: new Map(), removed: NONE_REMOVED }, version: 2 }), refusedAs("page-not-approved", /may have been changed/));
  await assert.rejects(readPrivatePage({ site, rules: { versions: approved, removed: NONE_REMOVED }, version: 1 }), refusedAs("page-not-approved", /version of the rules this app is on/));
  await assert.rejects(readPrivatePage({ site, rules: { versions: approved, removed: new Set([FINGERPRINT]) }, version: 2 }), refusedAs("page-not-approved", /was removed/));
});

test("an app is told when the site can't be reached", async () => {
  await assert.rejects(readPrivatePage({ site: "http://127.0.0.1:1", rules: { versions: new Map(), removed: NONE_REMOVED }, version: 1 }), refusedAs("site-unreachable", /127\.0\.0\.1/));
});
