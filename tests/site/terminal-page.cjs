const { loadPage, reply } = require("./page.cjs");

const MODELS = [
  { id: "smol", name: "SmolLM2", line: "A small model." },
  { id: "qwen", name: "Qwen", line: "A bigger model." },
];

function chatStreams() {
  const streams = [];
  class EventSource {
    constructor(url) {
      Object.assign(this, { url, readyState: 1, shut: false });
      streams.push(this);
    }
    close() { this.shut = true; }
  }
  return { streams, EventSource };
}

function chatServer({ models, info, post }) {
  return (url, request) => {
    if (url === "/rpc/info") return reply(200, info);
    return request.method === "POST" ? post(JSON.parse(request.body)) : reply(200, { models, textMax: 500 });
  };
}

function readerOf(page, streams) {
  const posted = () => page.requests.filter((r) => r.options.method === "POST").map((r) => JSON.parse(r.options.body));
  const texts = (selector) => page.$$(selector).map((n) => n.textContent);
  const say = async (text) => {
    page.$("[data-input]").value = text;
    page.fire(page.$("[data-form]"), "submit");
    await page.settle();
  };
  const hear = async (event) => {
    streams.at(-1).onmessage({ data: typeof event === "string" ? event : JSON.stringify(event) });
    await page.settle();
  };
  const begin = async (text = "hello") => {
    await say(text);
    await hear({ type: "hello", chat: "c1", turns: [], now: { turn: 1, text, reply: "", state: "writing" } });
  };
  return { posted, texts, say, hear, begin };
}

async function openTerminal({ models = MODELS, post = () => reply(200, { chat: "c1", turn: 1 }), info = { turns: [] }, search = "", ...options } = {}) {
  const { streams, EventSource } = chatStreams();
  const fetch = chatServer({ models, info, post });
  const page = loadPage({ html: "terminal/index.html", scripts: ["terminal/terminal.js"], url: `https://neuronnetwork.dev/terminal/${search}`, fetch, globals: { EventSource }, ...options });
  await page.settle();
  return { ...page, streams, ...readerOf(page, streams) };
}

module.exports = { openTerminal };
