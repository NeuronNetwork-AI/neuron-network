import type { IncomingMessage, RequestListener, Server, ServerResponse } from "node:http";

export const FAILED = { error: "server", message: "Something went wrong here. Try again in a moment." };

type Log = (line: string) => void;
type Handle = (req: IncomingMessage, res: ServerResponse) => unknown;

const wordsOf = (error: unknown): unknown => (error instanceof Error && error.stack ? error.stack : error);

function answerFailure(req: IncomingMessage, res: ServerResponse, error: unknown, log: Log): void {
  log(`${req.method} ${(req.url ?? "").split("?")[0]} failed: ${wordsOf(error)}`);
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(500, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(FAILED));
}

export function guarded(handle: Handle, log: Log): RequestListener {
  return (req, res) => {
    try {
      Promise.resolve(handle(req, res)).catch((e: unknown) => answerFailure(req, res, e, log));
    } catch (e) {
      answerFailure(req, res, e, log);
    }
  };
}

export function stopTaking(server: Server, streams: Iterable<ServerResponse>): void {
  server.close();
  server.closeIdleConnections();
  for (const res of streams) res.end();
}
