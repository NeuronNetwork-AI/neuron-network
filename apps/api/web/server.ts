import http from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createApi } from "../contract/index.ts";
import { guarded } from "../http/index.ts";
import { everyFeature } from "./features.ts";
import type { WebParts } from "./features.ts";

const SITE_ON_THIS_MACHINE = ["http://localhost:4173", "http://127.0.0.1:4173"];
const POSTED_FROM_PAGES = new Set(["/rpc", "/feed/ask", "/feed/picks", "/feed/profile", "/feed/chat", "/feed/holder", "/feed/private/ask", "/feed/private/lock-again", "/feed/private/read", "/feed/private/stop", "/feed/operators/link", "/feed/operators/mine", "/feed/operators/sign-in", "/feed/operators/sign-out"]);
const HEALTH = new Set(["/health", "/feed/health"]);
const MAY_POST = { "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" };
const HEALTH_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-cache" };

type WebGiven = { host: string; port: number; origins: readonly string[]; parts: WebParts; health: () => object; log?: (line: string) => void };

export function serveWeb({ host, port, origins, parts, health, log = console.error }: WebGiven): Server {
  const pages = new Set([...SITE_ON_THIS_MACHINE, ...origins]);
  const api = createApi({ features: everyFeature(parts), log });

  const answer = (req: IncomingMessage, res: ServerResponse): unknown => {
    const { origin } = req.headers;
    if (origin && pages.has(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
    const path = (req.url ?? "").split("?")[0] ?? "";
    if (req.method === "OPTIONS" && POSTED_FROM_PAGES.has(path)) return res.writeHead(204, MAY_POST).end();
    if (!HEALTH.has(path)) return api.answer(req, res);
    const words = JSON.stringify(health());
    return res.writeHead(200, HEALTH_HEADERS).end(words);
  };

  const server = http.createServer(guarded(answer, log));
  api.ready().then(() => server.listen(port, host), (error: unknown) => server.emit("error", error));
  return server;
}
