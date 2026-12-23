import http from "node:http";
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";

export function refuse(req: IncomingMessage, res: ServerResponse, status: number, error: string, message: string): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify({ error, message }));
  req.resume();
}

export function pass(req: IncomingMessage, res: ServerResponse, target: URL, headers: OutgoingHttpHeaders, answered?: (status: number) => void): void {
  const up = http.request(target, { method: req.method, headers }, (r) => {
    const status = r.statusCode ?? 502;
    if (answered) answered(status);
    const type = r.headers["content-type"];
    res.writeHead(status, { ...(type ? { "Content-Type": type } : {}), "Cache-Control": "no-store" });
    r.pipe(res);
    req.unpipe(up);
    req.resume();
  });
  up.on("error", () => refuse(req, res, 502, "down", "The chain isn't answering right now"));
  res.on("close", () => up.destroy());
  if (req.method === "POST") req.pipe(up);
  else up.end();
}
