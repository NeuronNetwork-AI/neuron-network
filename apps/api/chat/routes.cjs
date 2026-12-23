"use strict";

const { sendJson, clientOf, postedObject } = require("../http/index.cjs");
const { ChatError } = require("./chats.cjs");

const PING_MS = 15_000;
const CLOSED = { error: "closed", message: "The terminal isn't open right now." };
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" };
const TOO_MANY_POSTS = { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds.", retryIn: 10 };

// A reader's own terminal (chats.cjs). GET /feed/chat says whether it's open and how busy it
// is; POST /feed/chat ({ text, chat?, model?, pass? }) sends a message, in a new conversation when `chat` is
// left out (with the model `model` names, one of the ids GET /feed/chat lists), and answers { chat, turn, ahead }.
// A model kept for holders also needs `pass` with every message (POST /feed/holder gives one).
// GET /feed/chat/events?chat=<id> streams that
// conversation (Server-Sent Events): a hello with everything so far, then each thing as it
// happens. Limits are per conversation and per reader (told apart the way /rpc tells them
// apart).
function chatRoutes({ allowed, chats, refusedByGate }) {
  if (!refusedByGate) throw new Error("chat: the routes need refusedByGate, to tell a gate's refusal from a fault");

  const howBusy = (req, res) => {
    if (!chats) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), 1)) return sendJson(res, 429, TOO_MANY);
    return sendJson(res, 200, { open: true, ...chats.info() });
  };

  const takeMessage = async (req, res) => {
    if (!chats) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), 2)) return sendJson(res, 429, TOO_MANY_POSTS);
    const { body, status } = await postedObject(req);
    if (!body) return sendJson(res, status, { error: status === 413 ? "size" : "body", message: status === 413 ? "That message is too long to send." : "That isn't a message this page made. Send it again." });
    try {
      const str = (v) => (typeof v === "string" ? v : null);
      return sendJson(res, 200, await chats.send(body.chat ?? null, body.text, clientOf(req), str(body.model), str(body.pass)));
    } catch (e) {
      if (!(e instanceof ChatError) && !refusedByGate(e)) throw e;
      return sendJson(res, e.status, { error: e.code, message: e.message, retryIn: e.retryIn });
    }
  };

  const streamEvents = (req, res) => {
    if (!chats) return sendJson(res, 404, CLOSED);
    if (!allowed(clientOf(req), 2)) return sendJson(res, 429, TOO_MANY);
    const id = new URLSearchParams((req.url || "").split("?")[1] || "").get("chat") || "";
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write("retry: 3000\n\n");
    const send = (ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
    const stop = chats.watch(id, (ev) => {
      send(ev);
      if (ev.type === "closed") res.end();
    });
    // No such conversation (it ended, or the terminal restarted): the page starts a new one.
    if (!stop) {
      send({ type: "gone", message: "That conversation has ended." });
      return res.end();
    }
    const ping = setInterval(() => res.write(": ping\n\n"), PING_MS);
    req.on("close", () => {
      stop();
      clearInterval(ping);
    });
  };

  const routes = [
    { method: "GET", path: "/feed/chat", answer: howBusy },
    { method: "POST", path: "/feed/chat", answer: (req, res) => takeMessage(req, res).catch(() => { if (!res.headersSent) res.writeHead(500).end(); }) },
    { method: "GET", path: "/feed/chat/events", answer: streamEvents },
  ];
  const find = (method, url) => routes.find((r) => r.method === method && r.path === url);

  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => find(req.method, url).answer(req, res, url),
  };
}

module.exports = { chatRoutes };
