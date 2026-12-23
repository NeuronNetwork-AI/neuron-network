"use strict";

const WINDOW_MS = 10_000;
// Calls per 10 s, counted per batch item, and a fifth of one when the window already holds the
// answer (reads.cjs): per viewer (X-Real-IP from Railway's edge, which the site's Caddy passes
// through; else the first X-Forwarded-For address; else the socket) and for everyone together,
// so no single viewer can load the node. A spoofed address only splits one viewer's allowance;
// the total still holds.
const PER_CLIENT = 300;
const TOTAL = 3000;
function allowance({ now = Date.now } = {}) {
  let use = { window: 0, total: 0, byClient: new Map() };
  return (client, calls) => {
    const window = Math.floor(now() / WINDOW_MS);
    if (window !== use.window) use = { window, total: 0, byClient: new Map() };
    const mine = (use.byClient.get(client) || 0) + calls;
    if (mine > PER_CLIENT || use.total + calls > TOTAL) return false;
    use.byClient.set(client, mine);
    use.total += calls;
    return true;
  };
}

module.exports = { allowance };
