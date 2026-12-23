import { existsSync } from "node:fs";
import path from "node:path";
import type { Connect, Plugin } from "vite-plus";
import { isMoved, OLD_SITE } from "./places.ts";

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

export function oldPages(): Plugin {
  return {
    name: "old-pages",
    configureServer: (server) => {
      server.middlewares.use(showOldPage);
    },
  };
}
