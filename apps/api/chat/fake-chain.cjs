"use strict";

const { Chats } = require("./chats.ts");

const NOON = Date.parse("2026-12-15T12:00:00.000Z");
const bytesOf = (text) => [...Buffer.from(text, "utf8")];
const textOf = (tokens) => Buffer.from(tokens).toString();

function fakeChain({ reply = () => "Hello there.", maxSeq = 400, gated = false, run = null } = {}) {
  const sessions = new Map();
  const calls = [];
  const gates = [];
  const state = { genesis: "g1", fail: 0 };
  const has = (slot) => sessions.get(slot.i)?.genesis === state.genesis;
  const writeReply = async ({ tokens, maxNew }, { onTokens, onProgress }) => {
    const ids = bytesOf(reply(textOf(tokens))).slice(0, maxNew);
    ids.forEach((id, k) => {
      onTokens([id]);
      onProgress({ sent: k + 1, writing: true });
    });
    return { tokens: ids, done: 1, sent: 7 * ids.length, slots: [10, 20], ms: 1500 };
  };
  const b = {
    model: { name: "test-model" },
    lane: false,
    maxSeq,
    systemIds: bytesOf("<S>"),
    piece: (token) => Buffer.from([token]),
    turnIds: async (text) => bytesOf(`<U>${text}<A>`),
    made: has,
    holds: has,
    forget: (slot) => {
      calls.push(["forget", slot.i]);
      sessions.delete(slot.i);
    },
    start: async (slot, prompt, maxNew) => {
      calls.push(["start", slot.i, textOf(prompt)]);
      const tx = has(slot) ? "restart" : "create";
      sessions.set(slot.i, { tokens: [...prompt], genesis: state.genesis, maxNew });
      return { session: `S${slot.i}`, tx };
    },
    append: async (slot, ids, maxNew) => {
      if (!has(slot)) throw new Error("no session to append to");
      calls.push(["append", slot.i, textOf(ids)]);
      const session = sessions.get(slot.i);
      session.tokens.push(...ids);
      session.maxNew = maxNew;
      return { session: `S${slot.i}`, tx: "append" };
    },
    run: async (slot, hear) => {
      if (!has(slot)) throw new Error("no session to run");
      if (gated) await new Promise((letGo) => gates.push(letGo));
      if (state.fail > 0) {
        state.fail -= 1;
        throw new Error("the node went away");
      }
      const session = sessions.get(slot.i);
      const written = await (run ?? writeReply)(session, hear);
      session.tokens.push(...written.tokens);
      return { ...written, nTokens: session.tokens.length };
    },
  };
  return { b, calls, sessions, state, gates, release: () => gates.shift()() };
}

function terminal(chainOptions = {}, limits = {}) {
  const chain = fakeChain(chainOptions);
  const clock = { t: NOON };
  const logged = [];
  const chats = new Chats(chain.b, { limits, now: () => clock.t, log: (line) => logged.push(line) });
  const watch = (id) => {
    const heard = [];
    chats.watch(id, (event) => heard.push(event));
    return heard;
  };
  const say = async (id, text, client = "1.1.1.1") => {
    const sent = chats.send(id, text, client);
    await settle();
    return sent;
  };
  return { chats, chain, clock, logged, watch, say };
}

async function settle() {
  for (let i = 0; i < 50; i++) await new Promise((resolve) => setImmediate(resolve));
}

function refusalOf(send) {
  try {
    send();
  } catch ({ code, status, message, retryIn }) {
    return { code, status, message, ...(retryIn === undefined ? {} : { retryIn }) };
  }
  return null;
}

module.exports = { fakeChain, refusalOf, settle, terminal };
