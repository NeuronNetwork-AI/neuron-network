import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { brokenLinks } from "./site-links.ts";

function madeUpSite(t: TestContext, files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "made-up-site-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

test("a link, a style, a script, an image and a fragment that lead nowhere are each reported", (t) => {
  const root = madeUpSite(t, {
    "index.html": '<head><link href="gone.css"><script src="gone.js"></script></head><body><img src="gone.png"><a href="docs/gone.html">x</a><a href="docs/#nowhere">y</a></body>',
    "docs/index.html": '<h2 id="here">Here</h2>',
  });

  const broken = brokenLinks(root);

  assert.deepEqual(broken, [
    "index.html: docs/gone.html (no such file)",
    "index.html: docs/#nowhere (no such id)",
    "index.html: gone.css (no such file)",
    "index.html: gone.js (no such file)",
    "index.html: gone.png (no such file)",
  ]);
});

test("links that a browser or the servers can answer are not reported", (t) => {
  const root = madeUpSite(t, {
    "index.html": '<a href="docs">a</a><a href="/docs/?q=1#here">b</a><a href="/feed/picks">c</a><a href="https://example.com/gone">d</a><a href="#top-of">e</a><h1 id="top-of">t</h1>',
    "docs/index.html": '<a href="../">home</a><h2 id="here">Here</h2>',
  });

  const broken = brokenLinks(root);

  assert.deepEqual(broken, []);
});
