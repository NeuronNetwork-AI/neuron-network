"use strict";

const { sendJson, clientOf, postedObject } = require("../http/index.cjs");
const { HolderError } = require("./holders.cjs");

// Signing in as a NEURON holder, for a model kept for holders, in two steps (see holders.cjs):
// { wallet } gets back the message to sign ({ sign }); { message, signature } gets a holder a
// pass ({ pass, wallet, until }), which the page sends with its messages to that model. A
// signature is checked and Solana is asked for anything that looks like a sign-in, so every post
// also counts against the viewer's and everyone's allowance of calls (allowed), five each.
// A wallet that holds none is an ordinary answer ({ none: true, message }), not a refusal: many
// wallets that try will hold none, and a browser writes a 403 into its console as an error.
const HOLDERS_CLOSED = { error: "closed", message: "No model here is kept for holders right now." };
const TOO_MANY = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds.", retryIn: 10 };

function accessRoutes({ allowed, holders }) {
  const signIn = async (req, res) => {
    if (!holders) return sendJson(res, 404, HOLDERS_CLOSED);
    if (!allowed(clientOf(req), 5)) return sendJson(res, 429, TOO_MANY);
    const { body, status } = await postedObject(req);
    if (!body) return sendJson(res, status, { error: status === 413 ? "size" : "body", message: "That isn't a sign-in this page made. Try again." });
    try {
      return sendJson(res, 200, body.signature !== undefined ? await holders.signIn(body, clientOf(req)) : { sign: holders.prepare(body) });
    } catch (e) {
      if (!(e instanceof HolderError)) throw e;
      if (e.code === "none") return sendJson(res, 200, { none: true, message: e.message, retryIn: e.retryIn });
      return sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
    }
  };

  const routes = [{ method: "POST", path: "/feed/holder", answer: (req, res) => signIn(req, res).catch(() => { if (!res.headersSent) res.writeHead(500).end(); }) }];
  const find = (method, url) => routes.find((r) => r.method === method && r.path === url);

  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => find(req.method, url).answer(req, res),
  };
}

module.exports = { accessRoutes };
