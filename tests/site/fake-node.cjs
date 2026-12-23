const { matchesSelector } = require("./selectors.cjs");
const { classListOf } = require("./class-list.cjs");
const { addProperties } = require("./fake-properties.cjs");

const isUnknown = (target, key) => typeof key === "string" && key !== "then" && !(key in target);
const loud = (target) => new Proxy(target, {
  get(t, key) {
    if (isUnknown(t, key)) throw new Error(`the fake page has no "${key}"`);
    return Reflect.get(t, key);
  },
});

const NO_LAYOUT = { scrollTop: 0, scrollHeight: 0, clientHeight: 0, offsetHeight: 0, offsetWidth: 0, scrollWidth: 0, clientWidth: 0, scrollLeft: 0 };
const dataAttribute = (key) => `data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

const radioGroup = (radios) => ({
  get value() { return radios.find((r) => r.checked)?.value ?? ""; },
  set value(v) { for (const radio of radios) radio.checked = radio.value === v; },
});

const neighbour = (node, step) => {
  const siblings = node.parentElement?.children ?? [];
  return siblings[siblings.indexOf(node) + step] ?? null;
};

class FakeNode {
  constructor(tag, doc) {
    Object.assign(this, NO_LAYOUT, { localName: tag, attributes: new Map(), childNodes: [], listeners: {}, inert: false });
    Object.assign(this, { style: { setProperty() {} }, ownValue: null, ownChecked: null, markup: "" });
    const hidden = { doc, parentElement: null, self: loud(this) };
    for (const [key, value] of Object.entries(hidden)) Object.defineProperty(this, key, { value, writable: true, enumerable: false });
    return this.self;
  }

  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }

  get tagName() { return this.localName.toUpperCase(); }
  get value() { return this.ownValue ?? this.getAttribute("value") ?? ""; }
  set value(v) { this.ownValue = String(v); }
  get checked() { return this.ownChecked ?? this.hasAttribute("checked"); }
  set checked(v) { this.ownChecked = Boolean(v); }

  get children() { return this.childNodes.filter((c) => typeof c !== "string"); }
  get childElementCount() { return this.children.length; }
  get options() { return this.querySelectorAll("option"); }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get content() { return this.self; }
  get offsetParent() { return this.closest("[hidden]") ? null : this.parentElement; }
  get isConnected() { return this.self === this.doc.documentElement || Boolean(this.parentElement?.isConnected); }
  get nextElementSibling() { return neighbour(this.self, 1); }
  get elements() {
    const fields = this.querySelectorAll("[name]");
    const radios = fields.filter((e) => e.type === "radio");
    const named = Object.fromEntries(fields.map((e) => [e.name, radios.includes(e) ? radioGroup(radios.filter((r) => r.name === e.name)) : e]));
    return { ...named, namedItem: (name) => named[name] ?? null };
  }

  get textContent() { return this.childNodes.map((c) => (typeof c === "string" ? c : c.textContent)).join(""); }
  set textContent(v) {
    const text = String(v ?? "");
    this.replaceChildren(...(text ? [text] : []));
  }
  get innerText() { return this.textContent; }
  set outerHTML(html) {
    const holder = this.doc.createElement("div");
    holder.innerHTML = html;
    this.parentElement.splice(this.self, [...holder.childNodes]);
    this.parentElement = null;
  }
  get previousElementSibling() { return neighbour(this.self, -1); }
  get innerHTML() { return this.markup; }
  set innerHTML(html) {
    this.markup = String(html);
    this.replaceChildren();
    this.doc.parse(this.markup, this.self);
  }

  adopt(node) {
    if (!node?.localName) return String(node);
    node.remove();
    node.parentElement = this.self;
    return node;
  }
  append(...nodes) { this.childNodes.push(...nodes.map((n) => this.adopt(n))); }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentElement = null;
    this.childNodes = [];
    this.append(...nodes);
  }
  splice(child, nodes) {
    const at = this.childNodes.indexOf(child);
    this.childNodes.splice(at, 1, ...nodes.map((n) => this.adopt(n)));
  }
  before(node) { this.parentElement.splice(this.self, [node, this.self]); }
  replaceWith(node) {
    this.parentElement.splice(this.self, [node]);
    this.parentElement = null;
  }
  remove() {
    this.parentElement?.splice(this.self, []);
    this.parentElement = null;
  }

  matches(selector) { return matchesSelector(this.self, selector); }
  closest(selector) { return this.matches(selector) ? this.self : (this.parentElement?.closest(selector) ?? null); }
  querySelectorAll(selector) {
    return this.children.flatMap((child) => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }

  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  dispatchEvent(event) {
    event.target ??= this.self;
    (this.listeners[event.type] ?? []).forEach((fn) => fn(event));
    if (!event.stopped) (this.parentElement ?? this.doc.above(this.self))?.dispatchEvent(event);
    return !event.defaultPrevented;
  }
  click() { this.doc.fire(this.self, "click"); }
  focus() { this.doc.activeElement = this.self; }
  requestSubmit() { this.doc.fire(this.self, "submit"); }
  showModal() { this.open = true; }
  close() {
    this.open = false;
    this.doc.fire(this.self, "close");
  }
  getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }; }
  scrollIntoView() {}
  setSelectionRange() {}

  get classList() { return classListOf(this); }
  get dataset() {
    return new Proxy({}, {
      get: (_, key) => this.getAttribute(dataAttribute(key)) ?? undefined,
      set: (_, key, value) => {
        this.setAttribute(dataAttribute(key), value);
        return true;
      },
    });
  }
}

addProperties(FakeNode.prototype);

module.exports = { FakeNode, loud };
