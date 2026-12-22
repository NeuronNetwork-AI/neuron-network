const COMPOUND = /^(\*|[a-z][\w-]*)?((?:#[\w-]+|\.[\w-]+|:checked|:not\(\.[\w-]+\)|\[[\w-]+(?:="[^"]*")?\])*)$/i;
const PART = /:not\(\.[\w-]+\)|#[\w-]+|\.[\w-]+|:checked|\[[^\]]+\]/g;
const STEP = /(?:\[[^\]]*\]|[^\s[])+/g;

function matchesAttribute(node, part) {
  const [name, value] = part.slice(1, -1).split("=");
  if (value === undefined) return node.hasAttribute(name);
  return node.getAttribute(name) === value.slice(1, -1);
}

function matchesPart(node, part) {
  if (part === ":checked") return node.checked;
  if (part.startsWith(":not(")) return !matchesPart(node, part.slice(5, -1));
  if (part[0] === "#") return node.id === part.slice(1);
  if (part[0] === ".") return node.classList.contains(part.slice(1));
  return matchesAttribute(node, part);
}

const matchesTag = (node, tag = "*") => tag === "*" || node.localName === tag;

function matchesCompound(node, compound) {
  const found = COMPOUND.exec(compound);
  if (!found) throw new Error(`the fake page can't read the selector "${compound}"`);
  const [, tag, parts] = found;
  return matchesTag(node, tag) && (parts.match(PART) ?? []).every((part) => matchesPart(node, part));
}

function ancestors(node) {
  const up = node.parentElement;
  return up ? [up, ...ancestors(up)] : [];
}

function matchesChain(node, chain) {
  if (!matchesCompound(node, chain.at(-1))) return false;
  const outer = chain.slice(0, -1);
  return outer.length === 0 || ancestors(node).some((up) => matchesChain(up, outer));
}

const matchesSelector = (node, selector) => selector.split(",").some((one) => matchesChain(node, one.match(STEP)));

module.exports = { matchesSelector };
