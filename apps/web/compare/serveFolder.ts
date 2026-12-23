import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import path from "node:path";

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

function fileFor(folder: string, url: string): string | null {
  const { pathname } = new URL(url, "http://localhost");
  const asked = path.join(folder, decodeURIComponent(pathname));
  const file = asked.endsWith("/") ? path.join(asked, "index.html") : asked;
  const isInside = file.startsWith(`${folder}${path.sep}`);
  return isInside && statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
}

export function serveFolder(folder: string): Promise<Server> {
  const server = createServer((request, response) => {
    const file = fileFor(folder, request.url ?? "/");
    if (!file) return response.writeHead(404).end();
    const type = TYPES[path.extname(file)] ?? "application/octet-stream";
    response.writeHead(200, { "Content-Type": type });
    return createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

export function addressOf(server: Server): string {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("the server has no port");
  return `http://127.0.0.1:${address.port}`;
}
