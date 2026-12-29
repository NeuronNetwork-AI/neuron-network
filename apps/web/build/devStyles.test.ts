import { readFileSync } from "node:fs";
import path from "node:path";
import { createServer } from "vite-plus";
import type { ViteDevServer } from "vite-plus";
import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { SOURCE } from "./places.ts";

let server: ViteDevServer;

function sentStyles(html: string): string[] {
  const { head } = new DOMParser().parseFromString(html, "text/html");
  return [...head.querySelectorAll("style")].map((style) =>
    path.relative(SOURCE, style.getAttribute("data-vite-dev-id") ?? ""),
  );
}

beforeAll(async () => {
  server = await createServer({
    configFile: path.resolve(SOURCE, "../vite.config.ts"),
    logLevel: "error",
    server: { middlewareMode: true, ws: false },
  });
}, 30_000);

afterAll(() => server.close());

test("a page served while developing arrives with its styles, in the order it imports them", async () => {
  const source = readFileSync(path.join(SOURCE, "docs/quickstart.html"), "utf8");
  const html = await server.transformIndexHtml("/docs/quickstart.html", source);

  expect(sentStyles(html)).toEqual([
    "styles/index.css",
    "docs/frame/layout.css",
    "docs/frame/prose.css",
    "docs/frame/tables.css",
    "docs/frame/stackedTables.css",
    "docs/frame/blocks.css",
    "docs/frame/ends.css",
  ]);
  expect(html).toContain("--color-glass");
});
