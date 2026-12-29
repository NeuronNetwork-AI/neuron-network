import { createHash } from "node:crypto";
import type { HtmlTagDescriptor, Plugin } from "vite-plus";
import { fontFilesIn } from "./fontFiles.ts";
import type { FontFile } from "./fontFiles.ts";

const STYLESHEET = "https://api.fontshare.com/v2/css?f[]=satoshi@400,500,700&display=swap";
const LONGEST_WAIT = 15_000;
const FIRST_ON_SCREEN = ["400", "500", "700"];
const WOFF2 = "wOF2";

type OwnCopy = { readonly weight: string; readonly fileName: string; readonly bytes: Uint8Array };

const HOSTED: HtmlTagDescriptor[] = [
  { tag: "link", attrs: { rel: "stylesheet", href: STYLESHEET }, injectTo: "head-prepend" },
];

async function answerFrom(address: string): Promise<Response> {
  const response = await fetch(address, { signal: AbortSignal.timeout(LONGEST_WAIT) });
  if (!response.ok) throw new Error(`${address} answered ${response.status}`);
  return response;
}

async function copyOf({ weight, address }: FontFile): Promise<OwnCopy> {
  const bytes = new Uint8Array(await (await answerFrom(address)).arrayBuffer());
  const kind = new TextDecoder().decode(bytes.subarray(0, WOFF2.length));
  if (kind !== WOFF2) throw new Error(`${address} is not a font`);
  const mark = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
  return { weight, fileName: `assets/satoshi-${weight}-${mark}.woff2`, bytes };
}

async function ownCopies(): Promise<OwnCopy[]> {
  const files = fontFilesIn(await (await answerFrom(STYLESHEET)).text());
  if (files.length === 0) throw new Error(`${STYLESHEET} lists no fonts`);
  return Promise.all(files.map(copyOf));
}

function faceOf({ weight, fileName }: OwnCopy): string {
  const source = `url("/${fileName}") format("woff2")`;
  return `@font-face{font-family:"Satoshi";src:${source};font-weight:${weight};font-display:swap}`;
}

function preloadOf({ fileName }: OwnCopy): HtmlTagDescriptor {
  const attrs = { rel: "preload", href: `/${fileName}`, as: "font", type: "font/woff2" };
  return { tag: "link", attrs: { ...attrs, crossorigin: true }, injectTo: "head-prepend" };
}

function ownFontTags(copies: readonly OwnCopy[]): HtmlTagDescriptor[] {
  const faces = copies.map(faceOf).join("");
  const early = copies.filter(({ weight }) => FIRST_ON_SCREEN.includes(weight));
  return [...early.map(preloadOf), { tag: "style", children: faces, injectTo: "head-prepend" }];
}

export function fontWhileBuilding(): Plugin {
  let tags = HOSTED;
  return {
    name: "font-build",
    apply: "build",
    async buildStart() {
      try {
        const copies = await ownCopies();
        copies.forEach(({ fileName, bytes }) =>
          this.emitFile({ type: "asset", fileName, source: bytes }),
        );
        tags = ownFontTags(copies);
      } catch (problem) {
        this.warn(`Satoshi stays on Fontshare's server, which is slower: ${String(problem)}`);
      }
    },
    transformIndexHtml: () => tags,
  };
}

export function fontWhileServing(): Plugin {
  return { name: "font-serve", apply: "serve", transformIndexHtml: () => HOSTED };
}
