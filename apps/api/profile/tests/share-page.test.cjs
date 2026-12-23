"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { sharePage } = require("../share-page.ts");

const WALLET = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const SITE = "https://site.test";
const ADDRESS = { site: SITE, profilePath: `/profile/?wallet=${WALLET}` };
const saying = (line) => ({ name: "Mia", about: "a shy cat who loves the moon", who: "Mia", line });
const saved = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");

test("the page is written byte for byte as it always was, with a reader's words as text", () => {
  const visit = { url: `${SITE}/feed/share/${WALLET}/40`, image: `${SITE}/feed/card/${WALLET}/40.png`, moment: saying(`"Tom & I" <b>won't</b> stop`) };
  assert.equal(sharePage({ ...ADDRESS, ...visit }), saved("shared-visit.html"));
});

test("a link to no visit shows the site's own card", () => {
  assert.equal(sharePage({ ...ADDRESS, url: `${SITE}/feed/share/${WALLET}`, image: null, moment: null }), saved("no-visit.html"));
});

test("a person is sent on by the script and not by a redirect, which a preview would follow past the picture", () => {
  const page = sharePage({ ...ADDRESS, url: SITE, image: null, moment: saying("Hi!") });
  assert.ok(page.includes(`location.replace("${SITE}/profile/?wallet=${WALLET}");`));
  assert.doesNotMatch(page, /http-equiv/i);
});

test("nothing in the page can end a tag, an attribute or the script early", () => {
  const sly = `"'><script>alert(1)</script></title>`;
  const page = sharePage({ site: SITE, profilePath: `/${sly}`, url: `${SITE}/${sly}`, image: `${SITE}/${sly}`, moment: { name: sly, about: sly, who: sly, line: sly } });
  assert.deepEqual([page.match(/<script/g).length, page.match(/<\/script/g).length, page.match(/<\/title/g).length], [1, 1, 1]);
  assert.ok(!page.slice(0, page.indexOf("<script>")).includes(`"'>`));
});
