"use strict";

const FAILED = { error: "server", message: "Something went wrong here. Try again in a moment." };

function answerFailure(req, res, error, log) {
  log(`${req.method} ${(req.url || "").split("?")[0]} failed: ${error && error.stack ? error.stack : error}`);
  if (res.headersSent) return res.destroy();
  res.writeHead(500, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(FAILED));
}

function guarded(handle, log) {
  return (req, res) => {
    try {
      Promise.resolve(handle(req, res)).catch((e) => answerFailure(req, res, e, log));
    } catch (e) {
      answerFailure(req, res, e, log);
    }
  };
}

function stopTaking(server, streams) {
  server.close();
  server.closeIdleConnections();
  for (const res of streams) res.end();
}

module.exports = { guarded, stopTaking, FAILED };
