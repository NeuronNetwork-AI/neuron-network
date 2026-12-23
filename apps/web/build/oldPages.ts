import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Connect, Plugin, ViteDevServer } from "vite-plus";
import { isMoved, movedFileAt, OLD_SITE, SOURCE } from "./places.ts";

function isOldPage(pathname: string): boolean {
  return (
    pathname.endsWith("/") &&
    !isMoved(pathname) &&
    existsSync(path.join(OLD_SITE, pathname, "index.html"))
  );
}

const showOldPage: Connect.NextHandleFunction = (request, _response, next) => {
  const [pathname = "/", search] = (request.url ?? "/").split("?");
  if (isOldPage(pathname)) {
    request.url = `${pathname}index.html${search ? `?${search}` : ""}`;
  }
  next();
};

function showMovedPage(server: ViteDevServer): Connect.NextHandleFunction {
  return (request, response, next) => {
    const [pathname = "/"] = (request.url ?? "/").split("?");
    const file = movedFileAt(pathname);
    if (!file) return next();
    const html = readFileSync(path.join(SOURCE, file), "utf8");
    server.transformIndexHtml(`/${file}`, html).then((page) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(page);
    }, next);
  };
}

export function oldPages(): Plugin {
  return {
    name: "old-pages",
    configureServer: (server) => {
      server.middlewares.use(showMovedPage(server));
      server.middlewares.use(showOldPage);
    },
  };
}
