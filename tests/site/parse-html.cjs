const VOID = ["meta", "link", "input", "img", "br", "hr", "source"];
const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": "\u00a0" };
const TOKEN = /<!--[\s\S]*?-->|<![^>]*>|<(script|style)\b[\s\S]*?<\/\1>|<\/([\w-]+)\s*>|<([\w-]+)((?:[\s/]+[^\s"'=<>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|[^<]+|</gi;
const ATTRIBUTE = /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

const decode = (text) => text.replace(/&#?\w+;/g, (entity) => ENTITIES[entity] ?? entity);

function elementFrom(doc, tag, attributes) {
  const node = doc.createElement(tag.toLowerCase());
  for (const [, name, double, single, bare] of attributes.matchAll(ATTRIBUTE)) node.setAttribute(name, decode(double ?? single ?? bare ?? ""));
  return node;
}

function openTag(stack, node, selfClosed) {
  stack.at(-1).append(node);
  const holdsNothing = selfClosed || VOID.includes(node.localName);
  if (!holdsNothing) stack.push(node);
}

const isText = (token, rawTag) => !rawTag && !token.startsWith("<!");

function parseInto(doc, html, root) {
  const stack = [root];
  for (const [token, rawTag, closing, tag, attributes, selfClosed] of html.matchAll(TOKEN)) {
    if (tag) openTag(stack, elementFrom(doc, tag, attributes), selfClosed);
    else if (closing) stack.splice(Math.max(1, stack.length - 1));
    else if (isText(token, rawTag)) stack.at(-1).append(decode(token));
  }
}

module.exports = { parseInto };
