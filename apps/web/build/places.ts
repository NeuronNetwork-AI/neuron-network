import { existsSync, globSync } from "node:fs";
import path from "node:path";

const webFolder = path.resolve(import.meta.dirname, "..");

export const SOURCE = path.join(webFolder, "src");
export const OLD_SITE = path.resolve(webFolder, "../site");
export const OUTPUT = path.join(webFolder, "dist");
export const PORT = 4173;

export function pageFiles(): string[] {
  return globSync("**/*.html", { cwd: SOURCE }).map((file) => path.join(SOURCE, file));
}

export function isMoved(pagePath: string): boolean {
  return existsSync(path.join(SOURCE, pagePath, "index.html"));
}
