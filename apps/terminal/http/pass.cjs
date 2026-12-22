// Passing a request from outside on to the driver's node (terminal.cjs), and the node's answer
// back. What may be passed is the caller's to say: models.cjs (a model's file) and work.cjs (an
// operator's machine that writes answers) each name their routes, sizes and headers.
"use strict";

const http = require("http");

/** Answers `req` with why it wasn't taken, in the shape the node's own routes use. */
function refuse(req, res, status, error, message) {
  if (res.headersSent) return res.destroy();
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify({ error, message }));
  req.resume();
}

/** Sends `req` to `target` on the node with `headers`, and its body too when it is a POST. The
 *  node's answer goes back as it comes, and `answered`, if given, is told its status. `body`, if
 *  given, is the POST's body already read from `req`, and is sent in its place. */
function pass(req, res, target, headers, answered, body = null) {
  const up = http.request(target, { method: req.method, headers }, (r) => {
    if (answered) answered(r.statusCode);
    const type = r.headers["content-type"];
    res.writeHead(r.statusCode, { ...(type ? { "Content-Type": type } : {}), "Cache-Control": "no-store" });
    r.pipe(res);
    // The node can answer before it has read the body (it turned the request down): let the rest
    // go by.
    req.unpipe(up);
    req.resume();
  });
  up.on("error", () => refuse(req, res, 502, "down", "The chain isn't answering right now"));
  res.on("close", () => up.destroy());
  if (body !== null) up.end(body);
  else if (req.method === "POST") req.pipe(up);
  else up.end();
}

module.exports = { pass, refuse };
