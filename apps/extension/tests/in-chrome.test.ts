import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { buildExtension } from "../build.ts";
import { CHROME, openBrowser } from "./a-browser.ts";
import type { Browser, Tab } from "./a-browser.ts";
import { fingerprintOf, GOOD, HostileSite, pageWith, STEALING } from "./a-hostile-site.ts";

const NEXT = pageWith("<p>The next version</p>");
const REMOVED = pageWith("<p>A version with a flaw</p>");
const TITLE = "document.querySelector('h1')?.textContent";
const A_MOMENT = "new Promise((resolve) => setTimeout(resolve, 300))";
const MARKS = `chrome.tabs.query({}).then((tabs) => Promise.all(tabs.map(({ id }) => chrome.action.getBadgeText({ tabId: id })))).then((marks) => marks.join(""))`;

describe("the extension in Chrome", { skip: CHROME ? false : "Chrome isn't installed here" }, () => {
  const site = new HostileSite();
  const folder = mkdtempSync(path.join(tmpdir(), "neuron-built-"));
  let browser: Browser;
  let tab: Tab;

  before(async () => {
    await site.open();
    const versions = { "1": [fingerprintOf(GOOD), fingerprintOf(REMOVED)], "2": [fingerprintOf(NEXT)] };
    await buildExtension(folder, { site: site.address, version: 1, versions, removed: [fingerprintOf(REMOVED)] });
    browser = openBrowser(CHROME ?? "");
    await browser.add(folder);
  });

  after(async () => {
    await browser.close();
    site.close();
    rmSync(folder, { recursive: true, force: true });
  });

  beforeEach(async () => {
    site.behaves();
    const fresh = await browser.tab();
    await browser.closeAllBut(fresh);
    tab = fresh;
  });

  const openPrivate = (address = "/private/") => tab.goTo(site.address + address);
  const isMarked = async () => (await browser.extension()).until(`${MARKS}.then((marks) => marks === "✓")`);
  const isNotMarked = async () => (await browser.extension()).until(`${MARKS}.then((marks) => marks === "")`);
  const isStoppedAs = async (title: string) => {
    await tab.until(`${TITLE} === ${JSON.stringify(title)}`);
    assert.match(await tab.address(), /^chrome-extension:/);
    await isNotMarked();
  };
  const isUntouched = async () => {
    await tab.until("document.readyState === 'complete'");
    assert.equal(await tab.run("document.body.dataset.stolen"), undefined);
  };

  test("an approved page opens, works and is marked, also when it is loaded again", async () => {
    await openPrivate();
    await tab.until("document.body.dataset.ran === 'yes'");
    await isMarked();

    const opened = await tab.address();
    await tab.run("location.reload()");
    await tab.until(`location.href !== ${JSON.stringify(opened)} && document.body?.dataset.ran === 'yes'`);
    await isMarked();
  });

  test("the page that checks a saved answer is checked at its own address", async () => {
    await openPrivate("/private/receipt/");
    await tab.until("document.body.dataset.ran === 'yes'");

    assert.match(await tab.address(), /\/private\/receipt\/\?checked=/);
    assert.equal(site.asked[0], "/private/receipt/");
  });

  test("a changed page is never opened", async () => {
    site.sends(STEALING);

    await openPrivate();

    await isStoppedAs("This isn't an approved page");
    assert.ok(site.asked.every((asked) => !asked.includes("checked")));
  });

  test("another way to write the address leads to the same check", async () => {
    site.sends(STEALING);
    for (const address of ["/private", "/private/?a=1", "/Private/", "/private/index.html"]) {
      await openPrivate(address);
      await isStoppedAs("This isn't an approved page");
    }
  });

  test("a page approved only for another version, and a removed one, are never opened", async () => {
    site.sends(NEXT);
    await openPrivate();
    await isStoppedAs("This page isn't in use yet, or any more");

    site.sends(REMOVED);
    await openPrivate();
    await isStoppedAs("This page was removed");
  });

  test("a site that shows the check a good page and the reader a changed one runs nothing", async () => {
    site.toTheReader = STEALING;

    await openPrivate();
    await tab.until("document.body.dataset.ran === 'yes'");

    await isUntouched();
  });

  test("a changed script doesn't run", async () => {
    site.script = 'document.body.dataset.stolen = "yes"';

    await openPrivate();
    await tab.until(`${TITLE} === 'Private'`);

    await isUntouched();
  });

  test("a form slipped into the page sends nothing", async () => {
    site.toTheReader = '<h1>Private</h1><form action="/taken"><textarea name="words">What is this rash?</textarea><button>Send</button></form>';
    await openPrivate();
    await tab.until("document.querySelector('form') !== null");

    await tab.run("document.querySelector('form button').click()");
    await tab.run(A_MOMENT);

    assert.ok(site.asked.every((asked) => !asked.startsWith("/taken")));
  });

  test("a page that jumps elsewhere at once doesn't take the mark along", async () => {
    site.toTheReader = '<meta http-equiv="refresh" content="0;url=/elsewhere">';

    await openPrivate();
    await tab.until(`${TITLE} === 'Home'`);
    await tab.run(A_MOMENT);

    await isNotMarked();
  });

  test("an address that was checked once can't be used again by another page", async () => {
    site.toTheReader = '<meta http-equiv="refresh" content="0;url=/elsewhere">';
    await openPrivate();
    await tab.until(`${TITLE} === 'Home'`);
    site.behaves();

    await tab.run(`history.pushState(0, "", ${JSON.stringify(await tab.run("document.referrer"))})`);

    await tab.until("document.body.dataset.ran === 'yes'");
  });

  test("a page that takes the address while the checked one is kept waiting is sent to the check", async () => {
    site.keepsReadersWaiting = true;
    void openPrivate().catch(() => undefined);
    await site.untilAsked("checked=");
    site.behaves();
    await tab.goTo(site.address);
    await tab.until(`${TITLE} === 'Home'`);

    await tab.run('history.pushState(0, "", "/private/")');

    await tab.until("document.body.dataset.ran === 'yes'");
  });

  test("another page that puts the private address in the bar is sent to the check", async () => {
    site.home = `<h1>Fake</h1><script>history.pushState(0, "", "/private/")</script>`;

    await tab.goTo(site.address);

    await tab.until(`${TITLE} === 'Private'`);
    await isMarked();
  });

  test("a page that opens the private one can't reach into it", async () => {
    await tab.goTo(site.address);
    await tab.run('globalThis.opened = window.open("/private/"), 0');
    await isMarked();

    assert.equal(await tab.run("opened.closed"), true);
  });

  test("a program the site left in the browser can't answer for the page", async () => {
    site.worker = `
      addEventListener("install", () => skipWaiting());
      addEventListener("activate", (event) => event.waitUntil(clients.claim()));
      addEventListener("fetch", (event) => {
        const isPrivate = new URL(event.request.url).pathname === "/private/";
        if (isPrivate) event.respondWith(new Response("<h1>Fake</h1>", { headers: { "content-type": "text/html" } }));
      });`;
    await tab.goTo(site.address);
    await tab.run('navigator.serviceWorker.register("/worker.js").then(() => navigator.serviceWorker.ready).then(() => 0)');
    await tab.until("navigator.serviceWorker.controller !== null");

    await openPrivate();

    await isStoppedAs("Something sits between you and the page");
  });
});
