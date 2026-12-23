// "Updating, back in a moment": a small line every page shows while the server restarts. chrome.js
// loads this on every page; the Terminal, which has no site header, loads it itself. The
// site holds a request through a restart for up to a minute (apps/site/deploy/Caddyfile), so a call to
// the server (/feed, /rpc or /sync) that takes more than four seconds, or that answers 503 with
// {"error":"down"} once the minute is up, shows it. It goes once a call answers normally, or a
// minute after the last sign of a restart when the page asks nothing more. A POST to /feed or
// /sync can take long on its own (an answer being written, a wallet signing in), so only its 503
// counts. Pages make their calls as before: fetch is only watched.
(() => {
  const SLOW_MS = 4000;
  const HOLD_MS = 60_000;
  const TEXT = "Updating, back in a moment";
  const start = { slow: 0, troubleAt: null };

  /** Whether a call is to the server, and whether its taking long is a sign of a restart, or
   *  null for a call to anywhere else. */
  function watched(url, method, here) {
    let u;
    try {
      u = new URL(url, here);
    } catch {
      return null;
    }
    const local = u.hostname === "127.0.0.1" || u.hostname === "localhost";
    if (u.origin !== new URL(here).origin && !local) return null;
    if (!/^\/(feed|rpc|sync)(\/|$)/.test(u.pathname)) return null;
    return { timed: method === "GET" || (method === "POST" && /^\/rpc(\/|$)/.test(u.pathname)) };
  }

  /** What an answer says: "down" while the server restarts, "ok" for anything else it answers. */
  const outcome = (status, body) => (status === 503 && body && body.error === "down" ? "down" : "ok");

  /** The state after a call passes four seconds ({ type: "slow" }) or ends ({ type: "done",
   *  wasSlow, outcome: "ok" | "down" | "failed", at }). A call that fails quickly (no network)
   *  says nothing about the server. */
  function next(state, e) {
    if (e.type === "slow") return { ...state, slow: state.slow + 1 };
    const slow = state.slow - (e.wasSlow ? 1 : 0);
    if (e.outcome === "ok") return { slow, troubleAt: null };
    if (e.outcome === "down" || e.wasSlow) return { slow, troubleAt: e.at };
    return { ...state, slow };
  }

  const showing = (state, now) => state.slow > 0 || (state.troubleAt !== null && now - state.troubleAt < HOLD_MS);

  const api = { watched, outcome, next, showing, start, SLOW_MS, HOLD_MS, TEXT };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
    return;
  }
  if (window.NeuronUpdating) return;
  window.NeuronUpdating = api;

  let state = start;
  let line = null;
  let recheck = null;
  const render = () => {
    if (!line) {
      if (!document.body) return;
      line = Object.assign(document.createElement("div"), { className: "updating" });
      line.setAttribute("role", "status");
      // A page can say where it goes (the Terminal: over its conversation, under its top bar).
      (document.querySelector("[data-updating-home]") || document.body).append(line);
    }
    const on = showing(state, Date.now());
    line.classList.toggle("is-on", on);
    line.textContent = on ? TEXT : "";
    clearTimeout(recheck);
    if (on && state.slow === 0) recheck = setTimeout(render, state.troubleAt + HOLD_MS - Date.now());
  };
  const send = (e) => {
    state = next(state, e);
    render();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", render);
  else render();

  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const request = typeof Request !== "undefined" && input instanceof Request ? input : null;
    const method = ((init && init.method) || (request ? request.method : "GET")).toUpperCase();
    const is = watched(request ? request.url : String(input), method, location.href);
    if (!is) return real(input, init);
    let wasSlow = false;
    const timer = is.timed ? setTimeout(() => { wasSlow = true; send({ type: "slow" }); }, SLOW_MS) : null;
    const done = (said) => {
      clearTimeout(timer);
      send({ type: "done", wasSlow, outcome: said, at: Date.now() });
    };
    return real(input, init).then(
      (res) => {
        if (res.status === 503) res.clone().json().then((body) => done(outcome(503, body)), () => done("ok"));
        else done("ok");
        return res;
      },
      (err) => {
        done("failed");
        throw err;
      },
    );
  };
})();
