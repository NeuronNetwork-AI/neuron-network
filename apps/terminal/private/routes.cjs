"use strict";

const { sendJson, clientOf, postedObject } = require("../http/index.cjs");
const { PrivateError } = require("./desk.cjs");

const CLOSED = { error: "closed", message: "Private answers aren't open here." };
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" };
const NOT_A_MESSAGE = { error: "body", message: "That isn't a message this page made. Send it again." };
// A check carries a question, an answer and its tokens.
const CHECK_MAX_BODY = 16 * 1024;

// A reader's private questions (desk.cjs). GET /feed/private says whether they are open;
// POST /feed/private ({ text, model }) answers one, in the answer to that request and nowhere
// else, with its receipt and salt; POST /feed/private/check ({ receipt, salt, prompt, answer,
// tokens }) says whether a question and an answer are the ones a receipt was given for; and
// GET /feed/private/receipt?id=<id> shows a receipt as it is kept. The question and the answer
// travel only in bodies, never in an address, so no request log holds them.
function privateRoutes({ allowed, desk, log = () => {} }) {
  const refused = (res, e) => {
    if (!(e instanceof PrivateError)) throw e;
    return sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
  };

  const isOpen = (req, res) => {
    if (!desk) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), 1)) return sendJson(res, 429, TOO_MANY);
    return sendJson(res, 200, { open: true, ...desk.info() });
  };

  const ask = async (req, res) => {
    if (!desk) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), 2)) return sendJson(res, 429, TOO_MANY);
    const { body, status } = await postedObject(req);
    if (!body) return sendJson(res, status, NOT_A_MESSAGE);
    try {
      return sendJson(res, 200, await desk.ask({ model: body.model, text: body.text, client: clientOf(req) }));
    } catch (e) {
      return refused(res, e);
    }
  };

  const check = async (req, res) => {
    if (!desk) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), 2)) return sendJson(res, 429, TOO_MANY);
    const { body, status } = await postedObject(req, CHECK_MAX_BODY);
    if (!body) return sendJson(res, status, { error: "body", message: "A check is the receipt, the salt, the question, the answer and its tokens." });
    try {
      return sendJson(res, 200, await desk.check({ id: body.receipt, salt: body.salt, prompt: body.prompt, answer: body.answer, tokens: body.tokens }));
    } catch (e) {
      return refused(res, e);
    }
  };

  const receipt = (req, res) => {
    if (!desk) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), 1)) return sendJson(res, 429, TOO_MANY);
    const found = desk.receipt(new URL(req.url, "http://x").searchParams.get("id"));
    return found ? sendJson(res, 200, found) : sendJson(res, 404, { error: "none", message: "There is no receipt with that id here." });
  };

  // What fails without a reason a page can show is answered with none: its message could hold
  // anything, and the log hears only that it happened.
  const fault = (answer) => (req, res) =>
    Promise.resolve(answer(req, res)).catch((e) => {
      log(`private: a request failed (${e && e.name ? e.name : "unknown"})`);
      if (!res.headersSent) res.writeHead(500).end();
    });

  const routes = [
    { method: "GET", path: "/feed/private", answer: isOpen },
    { method: "POST", path: "/feed/private", answer: fault(ask) },
    { method: "POST", path: "/feed/private/check", answer: fault(check) },
    { method: "GET", path: "/feed/private/receipt", answer: fault(receipt) },
  ];
  const find = (method, url) => routes.find((r) => r.method === method && r.path === url);

  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => find(req.method, url).answer(req, res, url),
  };
}

module.exports = { privateRoutes };
