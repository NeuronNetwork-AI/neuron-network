import { readFileSync } from "node:fs";
import path from "node:path";
import type { Connect, Plugin, ViteDevServer } from "vite-plus";
import { pageFileAt, SOURCE } from "./places.ts";

function showPage(server: ViteDevServer): Connect.NextHandleFunction {
  return (request, response, next) => {
    const [pathname = "/"] = (request.url ?? "/").split("?");
    const file = pageFileAt(pathname);
    if (!file) return next();
    const html = readFileSync(path.join(SOURCE, file), "utf8");
    server.transformIndexHtml(`/${file}`, html).then((page) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(page);
    }, next);
  };
}

export function servePages(): Plugin {
  return {
    name: "serve-pages",
    configureServer: (server) => {
      server.middlewares.use(showPage(server));
    },
  };
}
