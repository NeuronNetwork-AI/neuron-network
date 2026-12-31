import http from "node:http";
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";
import { clientOf, sendJson } from "../../http/index.ts";
import type { Allowed } from "../../http/index.ts";
import { TOO_MANY } from "../too-many.ts";

const SYNC_PATH = /^\/sync(?:\/genesis\.json|\/file\/(?:programs|models)\/[A-Za-z0-9._-]{1,128}|\/check\/[1-9A-HJ-NP-Za-km-z]{32,44}|\/snapshot\/\d{1,20}|\/blocks)?$/;
const SYNC_BIG = /^\/sync\/(?:file|snapshot)\//;
const SYNC_BIG_AT_ONCE = 4;
const BLOCKS_NUMBERS = ["after", "limit", "wait"];
const PASSED_HEADERS = ["content-type", "content-length", "content-encoding", "x-neuron-tip"];

function blocksAsked(query: string): string {
  const asked = new URLSearchParams(query);
  const passed = new URLSearchParams();
  for (const name of BLOCKS_NUMBERS) {
    const number = asked.get(name) ?? "";
    if (/^\d{1,20}$/.test(number)) passed.set(name, number);
  }
  return passed.size ? `?${passed}` : "";
}

export function openDownloads({ nodeUrl, allowed }: { nodeUrl: () => string; allowed: Allowed }): (req: IncomingMessage, res: ServerResponse) => void {
  let bigNow = 0;
  return (req, res) => {
    const [url = "", query = ""] = (req.url ?? "").split("?");
    if (!SYNC_PATH.test(url)) return sendJson(res, 404, { error: "none", message: "There is nothing here to follow." });
    const big = SYNC_BIG.test(url);
    if (!allowed(clientOf(req), big ? 20 : 1)) return sendJson(res, 429, TOO_MANY);
    if (big && bigNow >= SYNC_BIG_AT_ONCE) return sendJson(res, 429, { error: "busy", message: "Others are downloading right now; try again in a minute" });
    const target = new URL(url + (url === "/sync/blocks" ? blocksAsked(query) : ""), nodeUrl());
    if (big) bigNow += 1;
    const up = http.request(target, { method: "GET", headers: { "Accept-Encoding": req.headers["accept-encoding"] || "identity" } }, (r) => {
      const headers: OutgoingHttpHeaders = { "Cache-Control": "no-store" };
      for (const name of PASSED_HEADERS) if (r.headers[name]) headers[name] = r.headers[name];
      res.writeHead(r.statusCode ?? 502, headers);
      r.pipe(res);
    });
    up.on("error", () => {
      if (!res.headersSent) sendJson(res, 502, { error: "down", message: "The chain isn't answering right now" });
      else res.destroy();
    });
    res.once("close", () => {
      up.destroy();
      if (big) bigNow -= 1;
    });
    up.end();
  };
}
