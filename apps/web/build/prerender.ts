import path from "node:path";
import react from "@vitejs/plugin-react";
import { isValidElement } from "react";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { createServer } from "vite-plus";
import type { Plugin, ViteDevServer } from "vite-plus";
import { PRERENDER_CACHE, SOURCE } from "./places.ts";

const EMPTY_PAGE = '<div id="page"></div>';
const ENTRY = /<script type="module" src="([^"]+)">/;

type Loader = Pick<ViteDevServer, "ssrLoadModule">;

export function entryOf(html: string, file: string): string {
  const source = ENTRY.exec(html)?.[1];
  if (!source || !html.includes(EMPTY_PAGE)) {
    throw new Error(`${file} needs ${EMPTY_PAGE} and one module script`);
  }
  return path.resolve(path.dirname(file), source);
}

async function loadPage(loader: Loader, entry: string): Promise<ReactElement> {
  const { page } = await loader.ssrLoadModule(entry);
  if (!isValidElement(page)) throw new Error(`${entry} must export the page it opens`);
  return page;
}

async function withContent(loader: Loader, html: string, file: string): Promise<string> {
  const page = await loadPage(loader, entryOf(html, file));
  return html.replace(EMPTY_PAGE, () => `<div id="page">${renderToString(page)}</div>`);
}

function pageLoader(): Promise<ViteDevServer> {
  return createServer({
    configFile: false,
    root: SOURCE,
    cacheDir: PRERENDER_CACHE,
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, ws: false },
    plugins: [react()],
  });
}

export function prerenderWhileBuilding(): Plugin {
  let loader: ViteDevServer | undefined;
  return {
    name: "prerender-build",
    apply: "build",
    buildStart: async () => {
      loader = await pageLoader();
    },
    transformIndexHtml: {
      order: "pre",
      handler: (html, { filename }) => {
        if (!loader) throw new Error("the page loader has not started");
        return withContent(loader, html, filename);
      },
    },
    buildEnd: () => loader?.close(),
  };
}

export function prerenderWhileServing(): Plugin {
  return {
    name: "prerender-serve",
    apply: "serve",
    transformIndexHtml: {
      order: "pre",
      handler: (html, { filename, server }) => {
        if (!server) return html;
        return withContent(server, html, filename);
      },
    },
  };
}
