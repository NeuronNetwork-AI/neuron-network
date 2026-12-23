const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { fakeDocument } = require("./dom.cjs");
const { fakeTimers } = require("./fake-timers.cjs");

const SITE = path.join(__dirname, "..", "..", "apps", "site");
const read = (file) => fs.readFileSync(path.join(SITE, file), "utf8");
function runningScript(document, file, url) {
  const tags = document.querySelectorAll("script[src]").map((tag) => new URL(tag.getAttribute("src"), url));
  const src = tags.find((address) => address.pathname === `/${file}`);
  return src ? { src: src.href } : null;
}
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => JSON.parse(typeof body === "string" ? body : JSON.stringify(body)) });

function storage(entries) {
  const kept = new Map(Object.entries(entries));
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
}

class FakeCustomEvent {
  constructor(type, init = {}) {
    Object.assign(this, { type, detail: init.detail });
  }
}

function fakeGlobals({ url, local = {}, session = {}, coarse = false, fetch }, requests) {
  return {
    location: new URL(url), localStorage: storage(local), sessionStorage: storage(session), innerWidth: 1280, innerHeight: 800,
    navigator: { clipboard: { writeText: async () => {} } },
    matchMedia: (query) => ({ matches: coarse && query === "(pointer: coarse)" }),
    fetch: async (address, options = {}) => {
      requests.push({ url: String(address), options });
      return fetch(String(address), options);
    },
    URL, URLSearchParams, TextEncoder, AbortSignal, btoa, CustomEvent: FakeCustomEvent,
  };
}

function eventTarget() {
  const listeners = {};
  return {
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    dispatchEvent: (event) => (listeners[event.type] ?? []).forEach((fn) => fn(event)),
  };
}

function finderIn(document) {
  return (selector) => {
    const found = document.querySelector(selector);
    if (!found) throw new Error(`no ${selector} on the page`);
    return found;
  };
}

function loadPage({ html, scripts, fetch = () => reply(404, {}), globals = {}, ...options }) {
  const window = eventTarget();
  const document = fakeDocument(read(html), window);
  const timers = fakeTimers();
  const requests = [];
  Object.assign(window, fakeGlobals({ ...options, fetch }, requests), timers.globals, { document, window }, globals);
  vm.createContext(window);
  scripts.forEach((file) => {
    document.currentScript = runningScript(document, file, options.url);
    vm.runInContext(read(file), window, { filename: file });
  });
  const $$ = (selector) => document.querySelectorAll(selector);
  return { window, document, $: finderIn(document), $$, requests, intervals: timers.intervals, settle: timers.settle, fire: document.fire };
}

module.exports = { loadPage, reply };
