import type { HtmlTagDescriptor, Plugin } from "vite-plus";

const SITE_URL = "https://neuronnetwork.dev";

type Attributes = Record<string, string | boolean>;

function meta(attrs: Attributes): HtmlTagDescriptor {
  return { tag: "meta", attrs, injectTo: "head-prepend" };
}

function link(attrs: Attributes): HtmlTagDescriptor {
  return { tag: "link", attrs, injectTo: "head-prepend" };
}

const EVERY_PAGE = [
  meta({ charset: "utf-8" }),
  meta({ name: "viewport", content: "width=device-width, initial-scale=1" }),
  meta({ name: "theme-color", content: "#0b0a0f" }),
  meta({ name: "color-scheme", content: "dark" }),
  link({ rel: "icon", href: "/favicon.png", type: "image/png" }),
  link({ rel: "preconnect", href: "https://api.fontshare.com" }),
  link({ rel: "preconnect", href: "https://cdn.fontshare.com", crossorigin: true }),
];

const SHARE_CARD = [
  meta({ property: "og:type", content: "website" }),
  meta({ property: "og:site_name", content: "Neuron Network" }),
  meta({ property: "og:image", content: `${SITE_URL}/brand/og-card.png?v=5` }),
  meta({ property: "og:image:width", content: "1200" }),
  meta({ property: "og:image:height", content: "630" }),
  meta({
    property: "og:image:alt",
    content: "Neuron Network. A blockchain built to run large language models.",
  }),
  meta({ name: "twitter:card", content: "summary_large_image" }),
  meta({ name: "twitter:site", content: "@NeuronNetworkAI" }),
];

function ownsViewport(html: string): boolean {
  return html.includes('name="viewport"');
}

function everyPageFor(html: string): HtmlTagDescriptor[] {
  if (!ownsViewport(html)) return EVERY_PAGE;
  return EVERY_PAGE.filter((tag) => tag.attrs?.["name"] !== "viewport");
}

function isShared(html: string): boolean {
  return html.includes('property="og:title"');
}

export function sharedHead(): Plugin {
  return {
    name: "shared-head",
    transformIndexHtml: (html) => {
      const everyPage = everyPageFor(html);
      return isShared(html) ? [...everyPage, ...SHARE_CARD] : everyPage;
    },
  };
}
