const { loadPage, reply } = require("./page.cjs");
const { fakeWallet, announce } = require("./fake-wallet.cjs");

const HOSTILE = '<img src=x onerror="alert(1)">';

const cat = (over = {}) => ({ id: "lily", name: "Lily", handle: "lily", color: "amber", persona: "A girl who likes kites.", traits: ["kites"], session: "SessionAAAAAAAAAAAAzzzz", lines: 2, tokens: 30, ...over });
const hello = (over = {}) => ({ type: "hello", run: "r1", chain: 1, model: { name: "small", sha256: "ab".repeat(32), bytes: 2000000, program: "ProgramAAAAAAAAzzzz" }, cast: [cat()], readers: [], ...over });
const turn = (over = {}) => ({ type: "turn", n: 1, who: "lily", kind: "speech", ...over });
const end = (over = {}) => ({ type: "end", n: 1, who: "lily", line: "Look up there.", slots: [10, 12], stepTxs: 4, tokens: 7, session: "SessionAAAAAAAAAAAAzzzz", ...over });
const guests = { nameMin: 2, nameMax: 12, traits: ["shy"], types: ["cat"], loves: ["the moon"], waiting: 0 };
const asks = { max: 100, waiting: 0 };
const recording = (events) => ({ recorded: "2026-11-23T05:53:59.448Z", events: events.map((e, t) => ({ ...e, t })) });

function feeds() {
  const opened = [];
  class EventSource {
    static CLOSED = 2;
    constructor(url) {
      Object.assign(this, { url, readyState: 1, closed: false });
      opened.push(this);
    }
    close() { this.closed = true; }
  }
  return { opened, EventSource };
}

function storyGlobals(feed, pageNow) {
  return {
    EventSource: feed.EventSource,
    performance: { now: () => 0 },
    cancelAnimationFrame() {},
    scrollBy() {},
    matchMedia: (query) => ({ matches: query === "(prefers-reduced-motion: reduce)" }),
    Option: function (label, value) {
      return Object.assign(pageNow().document.createElement("option"), { textContent: label, value });
    },
  };
}

async function openStory({ answer = () => reply(404, {}), wallets = [], feed = feeds() } = {}) {
  let page;
  const globals = storyGlobals(feed, () => page);
  page = loadPage({ html: "story/index.html", scripts: ["wallet.js", "story/story.js"], url: "https://neuronnetwork.dev/story/", fetch: answer, globals });
  announce(page, ...wallets);
  await page.settle();
  const send = async (...events) => {
    for (const ev of events) feed.opened.at(-1).onmessage({ data: JSON.stringify(ev), lastEventId: "" });
    await page.settle();
  };
  const drop = async () => {
    feed.opened.at(-1).onerror();
    await page.settle();
  };
  return { ...page, feed, send, drop };
}

async function openConnected({ greeting, answer, wallet = fakeWallet() }) {
  const page = await openStory({ answer, wallets: [wallet] });
  await page.send(greeting);
  page.$("[data-bar] [data-connect]").click();
  await page.settle();
  return page;
}

module.exports = { HOSTILE, asks, cat, end, guests, hello, openConnected, openStory, recording, turn };
