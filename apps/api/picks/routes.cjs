"use strict";

const { sendJson, clientOf, postedObject, sendLog } = require("../http/index.cjs");
const { PickError } = require("./picks.cjs");

const CLOSED = { error: "closed", message: "Picks aren't open right now." };
const TOO_MANY = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." };
const NOT_PICKS = "That isn't a set of picks this page made. Send it again.";

function picksRoutes({ allowed, file, picks }) {
  const picksLog = (req, res) => sendLog(req, res, { file, name: "Picks", none: "No picks have been sent here.", allowed });

  // A reader's picks, in three steps (see picks.cjs): { wallet } gets back ten lines to read;
  // { wallet, sheet, picks } the message to sign ({ sign }); { message, signature } sends the
  // signed picks. Limits are per wallet and per viewer, as for questions; and since a signature
  // is checked for anything that looks like picks, every post also counts against the viewer's
  // and everyone's allowance of calls (`allowed`), five calls each.
  const takePicks = async (req, res) => {
    if (!picks) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), 5)) return sendJson(res, 429, TOO_MANY);
    const { body, status } = await postedObject(req);
    if (!body) return sendJson(res, status, { error: status === 413 ? "size" : "body", message: NOT_PICKS });
    try {
      return sendJson(res, 200, body.signature !== undefined ? picks.submit(body) : body.picks !== undefined ? picks.prepare(body) : picks.deal(body, clientOf(req)));
    } catch (e) {
      if (!(e instanceof PickError)) throw e;
      return sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
    }
  };

  const routes = [
    { method: "GET", path: "/feed/picks", answer: picksLog },
    { method: "POST", path: "/feed/picks", answer: (req, res) => takePicks(req, res).catch(() => { if (!res.headersSent) res.writeHead(500).end(); }) },
  ];
  const find = (method, url) => routes.find((r) => r.method === method && r.path === url);

  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => find(req.method, url).answer(req, res, url),
  };
}

module.exports = { picksRoutes };
