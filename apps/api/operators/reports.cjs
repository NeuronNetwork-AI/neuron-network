"use strict";

const { Operators, OperatorError } = require("./operators.cjs");

const NODE_WAIT_MS = 5_000;

function askNode(nodeUrl) {
  return async (method, params) => {
    const r = await fetch(nodeUrl(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(NODE_WAIT_MS) });
    return (await r.json()).result;
  };
}

function openReports({ log, logged, file, maxBytes, oddAfter, chain, nodeUrl }) {
  const nodeCall = askNode(nodeUrl);
  const operators = new Operators({
    chain,
    tip: () => nodeCall("getSlot", []),
    block: async (slot) => {
      const b = await nodeCall("getBlock", [slot, { transactionDetails: "none", rewards: false }]);
      return b && b.neuron ? { blockhash: b.blockhash, stateRoot: b.neuron.stateRoot } : null;
    },
    limits: { oddAfter },
  });
  logged((entry) => operators.addLogged(entry));
  return {
    file,
    take: async (body, client) => {
      if (log.bytes >= maxBytes) throw new OperatorError("log", "This server's log of reports is full. Reports aren't taken for now.", { status: 503 });
      let entry;
      try {
        entry = await operators.take(body, client);
      } catch (e) {
        if (e instanceof OperatorError) throw e;
        throw new OperatorError("down", "The chain isn't answering right now. The next report will do.", { status: 503 });
      }
      if (!log.add(entry)) throw new OperatorError("down", "The report couldn't be saved just now. The next one will do.", { status: 503 });
      operators.taken(entry);
      return { ok: true, id: entry.id, agrees: entry.agrees, ...operators.info() };
    },
    list: () => operators.list(),
    pending: () => operators.pending(),
    info: () => ({ ...operators.info(), record: log.info() }),
    reset: (nextChain) => operators.reset(nextChain),
  };
}

module.exports = { openReports };
