"use strict";

const { sendJson, clientOf, postedObject, sendLog } = require("../http/index.cjs");
const { AskError } = require("./asks.cjs");

const CLOSED = { error: "closed", message: "Questions aren't open right now." };
const TOO_LONG = { error: "size", message: "That's too long to be a question." };
const NOT_A_QUESTION = { error: "body", message: "That isn't a question this page made. Send it again." };

function storyRoutes({ allowed, files, asks, feed, hello }) {
  // The terminal's logs, for anyone to read and check: readers' questions (GET /feed/ask), the
  // story (GET /feed/story), readers' picks (GET /feed/picks), readers' profiles (GET
  // /feed/profiles) and operators' reports (GET /feed/operators). `?from=<byte>` gives whole
  // lines from that offset, up to 256 KB, with where the next read starts and the log's size in
  // headers (X-Asks-Next and X-Asks-Size, or X-Story-…, X-Picks-…, X-Profiles-…, X-Operators-…).
  // A log only ever grows, so
  // a copy is kept up to date by asking for what comes after the copy's own size
  // (apps/terminal/scripts/asks-backup.cjs, apps/terminal/scripts/story-backup.cjs, apps/terminal/scripts/picks-backup.cjs). Each "asked" line of the
  // questions and each sheet of picks carries the message and the wallet's signature of it; each
  // entry of the story and of the picks names the hash of the entry before it.
  const log = (name, file, none) => (req, res) => sendLog(req, res, { file, name, none, allowed });

  // A reader's question, in two steps (see asks.cjs): { wallet, to, text } gets back the message
  // to sign ({ sign }); { message, signature } puts the question in line. Limits are per wallet and per
  // viewer (told apart the way /rpc tells them apart).
  const takeAsk = async (req, res) => {
    if (!asks) return sendJson(res, 404, CLOSED);
    const { body, status } = await postedObject(req);
    if (status === 413) return sendJson(res, 413, TOO_LONG);
    if (!body) return sendJson(res, 400, NOT_A_QUESTION);
    const client = clientOf(req);
    try {
      return sendJson(res, 200, body.signature !== undefined ? asks.submit(body, client) : asks.prepare(body, client));
    } catch (e) {
      if (!(e instanceof AskError)) throw e;
      return sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
    }
  };

  const routes = [
    { method: "GET", path: "/feed/ask", answer: log("Asks", files.asks, "No questions have been asked here.") },
    { method: "POST", path: "/feed/ask", answer: (req, res) => takeAsk(req, res).catch(() => { if (!res.headersSent) res.writeHead(500).end(); }) },
    { method: "GET", path: "/feed/story", answer: log("Story", files.story, "The story has no record here yet.") },
    { method: "GET", path: "/feed/pages", answer: log("Pages", files.pages, "No pages of the story have been posted to Solana from here.") },
    { method: "any", path: "/feed", answer: (req, res) => feed.follow(req, res, hello) },
  ];
  const find = (method, url) => routes.find((r) => (r.method === "any" || r.method === method) && r.path === url);

  feed.keepOpen();
  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => find(req.method, url).answer(req, res),
  };
}

module.exports = { storyRoutes };
