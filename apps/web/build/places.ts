import { existsSync, globSync } from "node:fs";
import path from "node:path";

const webFolder = path.resolve(import.meta.dirname, "..");

export const SOURCE = path.join(webFolder, "src");
export const OLD_SITE = path.resolve(webFolder, "../site");
export const OUTPUT = path.join(webFolder, "dist");
export const PRERENDER_CACHE = path.join(webFolder, "node_modules/.vite-prerender");
export const PORT = 4173;

export function pageFiles(): string[] {
  return globSync("**/*.html", { cwd: SOURCE }).map((file) => path.join(SOURCE, file));
}

export function pageFileAt(pathname: string): string | null {
  const asked = pathname.endsWith("/") ? `${pathname}index.html` : pathname;
  const file = path.posix.normalize(asked).slice(1);
  return file.endsWith(".html") && existsSync(path.join(SOURCE, file)) ? file : null;
}

export function sourceUrl(url: string): string {
  const { pathname, search } = new URL(url, "http://localhost");
  const isOurs = /\.(css|tsx?)$/.test(pathname) && existsSync(path.join(SOURCE, pathname));
  if (!isOurs || /[?&]import\b/.test(search)) return url;
  return `${pathname}${search}${search ? "&" : "?"}import`;
}
