const { FakeNode, loud } = require("./fake-node.cjs");
const { parseInto } = require("./parse-html.cjs");

const OUTER_TAG = /<\/?html[^>]*>/g;

const eventOf = (type, init) => ({
  type,
  defaultPrevented: false,
  stopped: false,
  preventDefault() { this.defaultPrevented = true; },
  stopPropagation() { this.stopped = true; },
  ...init,
});

function eventsOf(doc, proxy, window) {
  return {
    fire(target, type, init = {}) {
      const event = eventOf(type, init);
      target.dispatchEvent(event);
      return event;
    },
    above: (node) => (node === doc.documentElement ? proxy : null),
    addEventListener: (type, fn) => (doc.listeners[type] ??= []).push(fn),
    dispatchEvent(event) {
      (doc.listeners[event.type] ?? []).forEach((fn) => fn(event));
      if (!event.stopped) window.dispatchEvent(event);
    },
  };
}

function fakeDocument(html, window) {
  const doc = { listeners: {}, hidden: false, activeElement: null, readyState: "complete", currentScript: null };
  const proxy = loud(doc);
  doc.createElement = (tag) => new FakeNode(tag, proxy);
  doc.createElementNS = (_, tag) => new FakeNode(tag, proxy);
  doc.parse = (markup, root) => parseInto(proxy, markup, root);
  Object.assign(doc, eventsOf(doc, proxy, window));
  doc.documentElement = doc.createElement("html");
  doc.parse(html.replace(OUTER_TAG, ""), doc.documentElement);
  doc.head = doc.documentElement.querySelector("head");
  doc.body = doc.documentElement.querySelector("body");
  doc.querySelectorAll = (selector) => doc.documentElement.querySelectorAll(selector);
  doc.querySelector = (selector) => doc.documentElement.querySelector(selector);
  return proxy;
}

module.exports = { fakeDocument };
