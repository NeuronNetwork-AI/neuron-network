import type { IncomingMessage, ServerResponse } from "node:http";
import type { Allowed } from "../http/index.ts";
import type { ReadsStats } from "./reads.ts";
import { proxyRpc, readsOf } from "./window.ts";
import type { Notices, WatchedChain } from "./window.ts";

type Answer = (req: IncomingMessage, res: ServerResponse) => unknown;

export type ExplorerParts = { allowed: Allowed; chain: WatchedChain; notices: Notices | null; log?: (line: string) => void };
export type Explorer = {
  takes: (method: string | undefined, url: string) => boolean;
  answer: (req: IncomingMessage, res: ServerResponse, url: string) => unknown;
  stats: () => ReadsStats;
};

export function explorerRoutes({ allowed, chain, notices, log = console.error }: ExplorerParts): Explorer {
  const reads = readsOf(chain);
  let told = false;
  const tellSource = (source: string) => {
    if (told) return;
    told = true;
    log(`rpc: viewers told apart by ${source}`);
  };

  const calls: Answer = (req, res) =>
    proxyRpc(req, res, { reads, allowed, notices, tellSource }).catch(() => {
      if (!res.headersSent) res.writeHead(500).end();
    });

  const info: Answer = (_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache" });
    res.end(JSON.stringify(chain.info()));
  };

  const find = (method: string | undefined, url: string): Answer | undefined => {
    if (url === "/rpc" && method === "POST") return calls;
    return url === "/rpc/info" ? info : undefined;
  };

  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => find(req.method, url)?.(req, res),
    stats: () => reads.stats(),
  };
}
