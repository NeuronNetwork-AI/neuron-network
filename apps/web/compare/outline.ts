const KEPT_ATTRIBUTES =
  /^(aria-.+|alt|class|colspan|content|disabled|for|height|hidden|id|maxlength|name|open|placeholder|property|rel|role|scope|tabindex|target|title|type|value|width)$/;
const LINK_ATTRIBUTES = ["href", "src"];
const SKIPPED = ["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "LINK"];

function wordsIn(text: string | null): string {
  return (text ?? "").replace(/\s+/g, " ");
}

function linkOf(element: Element, name: string): string[] {
  const link = element.getAttribute(name);
  if (link === null) return [];
  const { origin, pathname, search, hash } = new URL(link, element.baseURI);
  const start = origin === element.ownerDocument.location.origin ? "" : origin;
  return [`${name}=${start}${pathname}${search}${hash}`];
}

function describe(element: Element): string {
  const attributes = [...element.attributes]
    .filter(({ name }) => KEPT_ATTRIBUTES.test(name))
    .map(({ name, value }) => `${name}=${wordsIn(value).trim()}`);
  const links = LINK_ATTRIBUTES.flatMap((name) => linkOf(element, name));
  return [element.tagName.toLowerCase(), ...[...attributes, ...links].toSorted()].join(" ");
}

function linesOfText(texts: readonly string[], indent: string): string[] {
  const words = wordsIn(texts.join("")).trim();
  return words ? [`${indent}"${words}"`] : [];
}

function linesOf(parent: Element, indent: string): string[] {
  const lines: string[] = [];
  let texts: string[] = [];
  const endText = () => {
    lines.push(...linesOfText(texts, indent));
    texts = [];
  };
  parent.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) texts.push(node.textContent ?? "");
    if (!(node instanceof Element) || SKIPPED.includes(node.tagName)) return;
    endText();
    if (node.id === "page") return void lines.push(...linesOf(node, indent));
    lines.push(`${indent}${describe(node)}`);
    if (!node.hasAttribute("hidden")) lines.push(...linesOf(node, `${indent}  `));
  });
  endText();
  return lines;
}

function linesOfHead(): string[] {
  const tags = [...document.head.querySelectorAll('meta, link[rel="canonical"], link[rel="icon"]')];
  return [`title "${document.title}"`, ...tags.map(describe).toSorted()];
}

export function outlinePage(): string[] {
  return [...linesOfHead(), describe(document.body), ...linesOf(document.body, "  ")];
}
