import assert from "node:assert/strict";
import test from "node:test";
import { checkPage } from "../page/index.ts";
import { Unreachable } from "../post.ts";
import { siteAnswering } from "./a-page-server.ts";

const PAGE = `<head><style>a{color:red}</style><script type="importmap">{"integrity":{"/a.js":"sha256-AAAA"}}</script><script type="module" integrity="sha256-AAAA" src="/a.js"></script></head><script>hello()</script>`;
const NEXT_PAGE = `${PAGE}<p>2</p>`;
const FINGERPRINT = "ed1dac6efd368d16157bcd7542326c427bfdab7654b8269229e229707c1968d5";
const NEXT_FINGERPRINT = "34402105821a5665f5a5f2acc532e3bee772aa48f99827c9f74f07e7212704b4";
const RULES = { versions: new Map([[1, new Set([FINGERPRINT])], [2, new Set([NEXT_FINGERPRINT])]]), removed: new Set<string>() };

test("an approved page is handed over with the only scripts and styles it may run", async (t) => {
  const url = await siteAnswering(t, (_, res) => res.end(PAGE));

  assert.deepEqual(await checkPage({ url, rules: RULES, version: 1 }), {
    verdict: "approved",
    fingerprint: FINGERPRINT,
    html: PAGE,
    policy:
      "default-src 'none'; " +
      "script-src 'sha256-PMSkM++gTgeaO+6su6Ea1d4lEPwTGxcJJjOCZbW45lo=' 'sha256-mTytrf2QssaOZNGNRT1WCtMRd3ocH8LJxQQu5qMUanU=' 'sha256-AAAA'; " +
      "style-src 'sha256-6hWWMOcF+mJesSJGYhmK2lkIIEw9Xc5XKGLPVzh8yxs='; " +
      "img-src 'self'; font-src 'self'; connect-src 'self' https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
});

test("a page with one letter changed is refused", async (t) => {
  const url = await siteAnswering(t, (_, res) => res.end(PAGE.replace("hello", "hallo")));

  assert.equal((await checkPage({ url, rules: RULES, version: 1 })).verdict, "not-approved");
});

test("a new page is accepted only by an app that moved to its version", async (t) => {
  const url = await siteAnswering(t, (_, res) => res.end(NEXT_PAGE));

  assert.equal((await checkPage({ url, rules: RULES, version: 1 })).verdict, "other-version");
  assert.equal((await checkPage({ url, rules: RULES, version: 2 })).verdict, "approved");
  assert.equal((await checkPage({ url, rules: RULES, version: 3 })).verdict, "other-version");
});

test("a removed page is refused in every version at once", async (t) => {
  const url = await siteAnswering(t, (_, res) => res.end(PAGE));
  const versions = new Map([[1, new Set([FINGERPRINT])], [2, new Set([FINGERPRINT])]]);
  const removed = new Set([FINGERPRINT]);

  assert.equal((await checkPage({ url, rules: { versions, removed }, version: 1 })).verdict, "removed");
  assert.equal((await checkPage({ url, rules: { versions, removed }, version: 2 })).verdict, "removed");
});

test("a page with no list of scripts may run none", async (t) => {
  const url = await siteAnswering(t, (_, res) => res.end("<p>2</p>"));
  const rules = { versions: new Map([[1, new Set(["d991ac8ab474774f801ab35c3db6120d48ee2ba8020bab0fa76861049406c0cb"])]]), removed: new Set<string>() };

  const page = await checkPage({ url, rules, version: 1 });

  assert.ok(page.verdict === "approved" && page.policy.includes("script-src 'none'; style-src 'none'"));
});

test("a page that can't be read is never judged", async (t) => {
  const asked: string[] = [];
  const url = await siteAnswering(t, (req, res) => {
    asked.push(String(req.url));
    if (req.url === "/private/moved") return void res.writeHead(302, { location: "/private/" }).end();
    if (req.url === "/private/down") return void res.writeHead(503).end(PAGE);
    if (req.url === "/private/huge") return void res.end("a".repeat(1_000_001));
    res.end(PAGE);
  });

  for (const path of ["moved", "down", "huge"]) await assert.rejects(checkPage({ url: url + path, rules: RULES, version: 1 }), Unreachable, path);
  assert.deepEqual(asked, ["/private/moved", "/private/down", "/private/huge"]);
  await assert.rejects(checkPage({ url: "http://127.0.0.1:1/private/", rules: RULES, version: 1 }), Unreachable);
});
