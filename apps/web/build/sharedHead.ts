import type { HtmlTagDescriptor, Plugin } from "vite-plus";
import { SITE_URL } from "./pageFacts.ts";

type Attributes = Record<string, string | boolean>;

function meta(attrs: Attributes): HtmlTagDescriptor {
  return { tag: "meta", attrs, injectTo: "head-prepend" };
}

function link(attrs: Attributes): HtmlTagDescriptor {
  return { tag: "link", attrs, injectTo: "head-prepend" };
}

const FETCH_ON_HOVER: HtmlTagDescriptor = {
  tag: "script",
  attrs: { type: "speculationrules" },
  children: JSON.stringify({
    prefetch: [{ where: { href_matches: "/*" }, eagerness: "moderate" }],
  }),
  injectTo: "head",
};

const EVERY_PAGE = [
  meta({ charset: "utf-8" }),
  meta({ name: "viewport", content: "width=device-width, initial-scale=1" }),
  meta({ name: "theme-color", content: "#0b0a0f" }),
  meta({ name: "color-scheme", content: "dark" }),
  link({ rel: "icon", href: "/favicon.png", type: "image/png" }),
  link({ rel: "apple-touch-icon", href: "/apple-touch-icon.png" }),
  FETCH_ON_HOVER,
];

const SHARE_CARD = [
  meta({ property: "og:type", content: "website" }),
  meta({ property: "og:site_name", content: "Neuron Network" }),
  meta({ property: "og:image", content: `${SITE_URL}/brand/share-card.jpg` }),
  meta({ property: "og:image:width", content: "1200" }),
  meta({ property: "og:image:height", content: "630" }),
  meta({
    property: "og:image:alt",
    content: "Neuron Network. A decentralized network for verifiable AI.",
  }),
  meta({ name: "robots", content: "index, follow, max-image-preview:large" }),
  meta({ name: "twitter:card", content: "summary_large_image" }),
  meta({ name: "twitter:site", content: "@NeuronNetworkAI" }),
];

function isLeftTo(html: string, tag: HtmlTagDescriptor): boolean {
  return html.includes(`name="${String(tag.attrs?.["name"])}"`);
}

function isShared(html: string): boolean {
  return html.includes('property="og:title"');
}

export function sharedHead(): Plugin {
  return {
    name: "shared-head",
    transformIndexHtml: (html) => {
      const tags = isShared(html) ? [...EVERY_PAGE, ...SHARE_CARD] : EVERY_PAGE;
      return tags.filter((tag) => !isLeftTo(html, tag));
    },
  };
}
