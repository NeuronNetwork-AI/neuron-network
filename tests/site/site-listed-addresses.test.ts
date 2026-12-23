import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ORIGIN, problemWith } from "./site-links.ts";

const SITE = path.join(import.meta.dirname, "..", "..", "apps", "site");
const read = (file: string) => fs.readFileSync(path.join(SITE, file), "utf8");
const leadingNowhere = (addresses: string[]) => addresses.filter((address) => problemWith(SITE, new URL(address, ORIGIN)));

test("every address in the sitemap leads to a page", () => {
  const listed = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, address]) => String(address));

  const broken = leadingNowhere(listed);

  assert.ok(listed.includes("https://neuronnetwork.dev/docs/what-runs-where/"));
  assert.deepEqual(broken, []);
});

test("every address of the site in llms.txt leads to a page", () => {
  const listed = [...read("llms.txt").matchAll(/https:\/\/neuronnetwork\.dev[\w\/.#-]*[\w\/]|(?<=[\s(])\/[a-z-]+\//g)].map(([address]) => address);

  const broken = leadingNowhere(listed);

  assert.ok(listed.includes("https://neuronnetwork.dev/docs/how-it-works/"));
  assert.deepEqual(broken, []);
});
