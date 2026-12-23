"use strict";

const fs = require("fs");
const path = require("path");
const { QUESTION_MAX_CHARS } = require("../moderation/index.ts");
const { Asks } = require("./asks.cjs");

function openAsks({ file, cast, chain, saved, onNoted, emit, log = (m) => console.error(m) }) {
  const asks = new Asks({ cast, chain });
  asks.restore(saved);

  const keep = (entry) => {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
    } catch (e) {
      log(`couldn't add to ${file}: ${e.message}`);
    }
  };

  const submit = (body, client) => {
    const a = asks.submit(body, client);
    keep({ type: "asked", id: a.id, wallet: a.wallet, to: a.to, text: a.text, chain: asks.chain, message: a.message, signature: a.signature });
    onNoted({ type: "asked", id: a.id, wallet: a.wallet, to: a.to, text: a.text });
    emit({ type: "ask", id: a.id, to: a.to, by: a.wallet, text: a.text, waiting: asks.waiting });
    return { ok: true, id: a.id, to: a.to, ahead: asks.ahead(a.id) };
  };

  const answered = (a, { n, who, line, promptTx, slots }) => {
    asks.answered(a.id);
    keep({ type: "answered", id: a.id, wallet: a.wallet, n, who, line, promptTx, slots, chain: asks.chain });
    onNoted({ type: "answered", id: a.id, wallet: a.wallet, n, line });
  };

  // The reader's question gets one more turn, then it's let go.
  const passed = (a, n) => {
    const again = asks.passed(a.id);
    if (!again) keep({ type: "unanswered", id: a.id, wallet: a.wallet, n });
    return again;
  };

  return {
    prepare: (body, client) => ({ sign: asks.prepare(body, client) }),
    submit,
    pick: (ids) => asks.pick(ids),
    answered,
    passed,
    info: () => ({ max: QUESTION_MAX_CHARS, waiting: asks.waiting }),
    reset: (nextChain) => { asks.chain = nextChain; },
    toJSON: () => asks.toJSON(),
  };
}

module.exports = { openAsks };
