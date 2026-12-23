"use strict";

const { DONE } = require("../../../packages/lane-client/lane.cjs");
const { blocked } = require("../moderation/index.ts");
const { chatLine, isEcho } = require("./characters.cjs");
const { tokensFor } = require("./session.cjs");

const CHAT_MAX_NEW = 40; // tokens an answer may take; a line is at most two sentences
const DRAWS = 3;
const WORK_EVERY_MS = 1000;

const unused = (line, { recent, checked }) => (!line ? "empty" : isEcho(line, recent) ? "echo" : checked && blocked(line) ? "blocked" : null);

function listener({ feed, session, plan, sentBefore, again, lane }) {
  const { n, kind, who } = plan;
  const decoder = new TextDecoder("utf-8");
  let raw = "";
  let shown = "";
  let workAt = 0;
  return {
    onProgress: ({ sent, writing }) => {
      if (Date.now() - workAt < WORK_EVERY_MS) return;
      workAt = Date.now();
      feed.emitLive({ type: "work", n, phase: writing ? "writing" : "reading", txs: sentBefore + sent, again, lane: lane || undefined });
    },
    onTokens: (ts) => {
      raw += decoder.decode(Buffer.concat(ts.map((t) => session.model.vocab[t])), { stream: true });
      const { line: so } = chatLine(raw, kind, who.name, false);
      if (so.length > shown.length && so.startsWith(shown)) {
        feed.emit({ type: "text", n, text: so.slice(shown.length) });
        shown = so;
      }
    },
  };
}

async function drawLine({ feed, session, plan, prompt, replyStart, recent, cosigners, lane }) {
  const { n, kind, who, seed, checked } = plan;
  // Why each draw that wasn't used wasn't: "empty", "echo" or "blocked".
  const dropped = [];
  let steps = 0;
  let r;
  // An answer that repeats the question or a recent line is drawn again; one that still
  // does after three draws passes, so a copy never enters the story (the model, once it
  // sees itself copying, copies more).
  for (let attempt = 0; attempt < DRAWS; attempt++) {
    if (attempt) {
      // Drawn again from the same place: the generator has moved on, so it comes out new.
      feed.emit({ type: "retry", n, seed });
      await session.rewind(replyStart - 1);
      await session.append(prompt.slice(-1), CHAT_MAX_NEW, cosigners);
    }
    r = await session.run(listener({ feed, session, plan, sentBefore: steps, again: attempt > 0, lane }));
    steps += r.sent;
    const res = chatLine(session.text(r.tokens), kind, who.name, r.done === DONE.ended);
    const why = unused(res.line, { recent, checked });
    if (!why) return { r, steps, dropped, line: res.line, kept: tokensFor(session, r.tokens, res.keep) };
    dropped.push(why);
  }
  return { r, steps, dropped, line: "", kept: 0 };
}

module.exports = { drawLine, CHAT_MAX_NEW };
