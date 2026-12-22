"use strict";

const BACKLOG_MAX = 600;
const PING_MS = 15_000;

function openFeed({ recording = false } = {}) {
  const clients = new Set();
  const recorded = [];
  // `run` names this process's story: a reconnecting viewer with the same run resumes it.
  let at = { run: Date.now().toString(36), started: Date.now(), seq: 0, backlog: [] };

  const toAll = (text) => {
    for (const res of clients) res.write(text);
  };

  // Live-only: how a line's work is going, about once a second. Viewers who connect later don't
  // need it, and kept in the backlog it would crowd out real lines; it has no id, so a reconnect
  // resumes from the last real event.
  const emitLive = (ev) => {
    ev.t = Date.now() - at.started;
    if (recording) recorded.push(ev);
    toAll(`data: ${JSON.stringify(ev)}\n\n`);
  };

  const emit = (ev) => {
    ev.t = Date.now() - at.started;
    ev.seq = ++at.seq;
    at.backlog.push(ev);
    if (at.backlog.length > BACKLOG_MAX) at.backlog.splice(0, at.backlog.length - BACKLOG_MAX);
    if (recording) recorded.push(ev);
    toAll(`id: ${ev.seq}\ndata: ${JSON.stringify(ev)}\n\n`);
  };

  const follow = (req, res, hello) => {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write("retry: 3000\n\n");
    // A reconnecting browser sends the last id it saw (a header, or ?last= from a page that
    // reconnects itself): send only what it missed, if the backlog still has it; otherwise
    // the whole backlog (hello.resume tells it which).
    const query = new URLSearchParams((req.url || "").split("?")[1] || "");
    const last = Number(req.headers["last-event-id"] || query.get("last") || 0);
    const oldest = at.backlog.length ? at.backlog[0].seq : at.seq + 1;
    const resume = last > 0 && last >= oldest - 1 && last <= at.seq;
    res.write(`data: ${JSON.stringify({ ...hello(), resume })}\n\n`);
    for (const ev of at.backlog) if (!resume || ev.seq > last) res.write(`id: ${ev.seq}\ndata: ${JSON.stringify(ev)}\n\n`);
    clients.add(res);
    req.on("close", () => clients.delete(res));
  };

  return {
    clients,
    recorded,
    get run() { return at.run; },
    get started() { return at.started; },
    emit,
    emitLive,
    follow,
    // Comments keep idle connections open through proxies.
    keepOpen: () => { setInterval(() => toAll(": ping\n\n"), PING_MS).unref(); },
    restore: ({ run, started, seq, backlog }) => { at = { run, started, seq, backlog }; },
    toJSON: () => ({ ...at }),
  };
}

module.exports = { openFeed };
