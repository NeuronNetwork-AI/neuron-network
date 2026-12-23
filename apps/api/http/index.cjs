"use strict";

const fs = require("fs");
const { pass, refuse } = require("./pass.cjs");
const { allowance } = require("./allowance.cjs");
const { guarded, stopTaking } = require("./requests.cjs");

// What a page posts for a reader (a question, picks): a small JSON object. Gives back
// { body }, or { status } when it's too long (413) or isn't one (400).
const POST_MAX_BODY = 4096;
async function postedObject(req, max = POST_MAX_BODY) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > max) return { status: 413 };
    chunks.push(c);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { body = null; }
  return body && typeof body === "object" && !Array.isArray(body) ? { body } : { status: 400 };
}
const sendJson = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};
const clientOf = (req) => String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "?";

const LOG_CHUNK = 256 * 1024;
function sendLog(req, res, { file, name, none, allowed }) {
  const fail = (status, error, message) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ error, message }));
  };
  if (!file || !fs.existsSync(file)) return fail(404, "none", none);
  if (!allowed(clientOf(req), 10)) return fail(429, "rate", "Too many requests; try again in a few seconds");
  const size = fs.statSync(file).size;
  const from = Number(new URLSearchParams((req.url || "").split("?")[1] || "").get("from") || 0);
  if (!Number.isInteger(from) || from < 0 || from > size) return fail(416, "range", `The log is ${size} bytes long.`);
  const buf = Buffer.alloc(Math.min(LOG_CHUNK, size - from));
  const fd = fs.openSync(file, "r");
  try {
    fs.readSync(fd, buf, 0, buf.length, from);
  } finally {
    fs.closeSync(fd);
  }
  // Whole lines only (a line is a few KB at most, so a chunk always holds one).
  const end = buf.lastIndexOf(10) + 1;
  res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", [`X-${name}-Next`]: String(from + end), [`X-${name}-Size`]: String(size), "Access-Control-Expose-Headers": `X-${name}-Next, X-${name}-Size` });
  res.end(buf.subarray(0, end));
}

module.exports = { sendJson, clientOf, postedObject, sendLog, allowance, pass, refuse, guarded, stopTaking };
