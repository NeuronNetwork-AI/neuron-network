"use strict";

const { PublicKey } = require("@solana/web3.js");
const { Chats, ChatRooms, chainBackend, LIMITS } = require("./chats.cjs");
const { readerSessionsFile } = require("./models.cjs");

const RETRY_MS = 5 * 60_000;
const LIVE_EVERY_MS = 10_000;
const SWEEP_EVERY_MS = 60_000;

async function openRooms({ list, chain, llm, Session, modelAt, chatInfo, chatInfoLater, encoderOf, encoders, sessionsFile, nodeCopy, liveAddresses, log }) {
  const liveIds = new Set();
  const addressOf = (entry) => (entry.address ? new PublicKey(entry.address) : chain().model.address);
  const rooms = [];
  const open = async (e, i, room, info, tokens) => {
    const backend = chainBackend({ chain, llm, info, enc: tokens, file: readerSessionsFile(sessionsFile, e.id, i), Session, modelAt, name: e.name, address: () => addressOf(e), ...(e.system ? { system: e.system } : {}) });
    await backend.init();
    room.chats = new Chats(backend, { log });
  };
  for (const [i, e] of list.entries()) {
    const room = { id: e.id, name: e.name, line: e.line, holders: e.holders === true, chats: null, address: () => addressOf(e).toBase58() };
    rooms.push(room);
    if (e.address) continue; // a model added to the lane: opened once it's live (openAdded, below)
    if (!encoders.has(e.model)) encoders.set(e.model, encoderOf(e.model));
    await open(e, i, room, chatInfo(e.model, { maxSeq: LIMITS.maxSeq }), encoders.get(e.model));
  }
  // A model with an address is one added to the chain's lane after it began. Its file is the
  // node's own copy (data/models/<address>.nllm), there once the model is live, so nothing but
  // its tokenizer has to come with this driver. It is read in the background, since a model of
  // 4 GB takes a while and the story goes on meanwhile, and the model is offered once it's open.
  // A try that fails is made again after five minutes.
  const tried = new Map(); // id -> when opening it last started or failed
  const opening = new Set(); // ids being opened now
  const openAdded = async (e, i, room) => {
    const info = await chatInfoLater(e.model, { maxSeq: LIMITS.maxSeq, blob: nodeCopy(e.address) });
    const tokens = encoders.get(e.model) || encoderOf(e.model);
    // The tokenizer here has to be this model's: a line it splits up reads back the same
    // through the model's own vocabulary.
    const line = "Hello, world. 123";
    const back = Buffer.concat((await tokens.encode(line)).map((t) => Buffer.from(info.vocab[t] || []))).toString();
    if (back !== line) {
      if (!encoders.has(e.model)) tokens.close();
      throw new Error(`the tokenizer named ${e.model} isn't the one of the model at ${e.address}`);
    }
    encoders.set(e.model, tokens);
    await open(e, i, room, info, tokens);
    log(`${e.id} (${e.address}) is open on readers' terminals`);
  };
  const openLive = () => {
    for (const [i, e] of list.entries()) {
      const room = rooms[i];
      if (!e.address || room.chats || opening.has(e.id) || !liveIds.has(e.id)) continue;
      if (tried.has(e.id) && Date.now() - tried.get(e.id) < RETRY_MS) continue;
      tried.set(e.id, Date.now());
      opening.add(e.id);
      openAdded(e, i, room)
        .catch((err) => {
          tried.set(e.id, Date.now());
          log(`${e.id} can't be opened on readers' terminals yet: ${err.message}`);
        })
        .finally(() => opening.delete(e.id));
    }
  };
  const refreshLive = async () => {
    try {
      const addresses = liveAddresses ? await liveAddresses() : null;
      liveIds.clear();
      for (const e of list) if (!addresses || addresses.has(addressOf(e).toBase58())) liveIds.add(e.id);
      if (liveAddresses) openLive();
    } catch (e) {
      log(`couldn't ask which models are live: ${e.message}`);
    }
  };
  if (!liveAddresses) for (const e of list) if (e.address) log(`${e.id} has an address, which only a model added to the model lane has: it isn't offered on this chain`);

  const start = async ({ passes, gated }) => {
    await refreshLive();
    setInterval(refreshLive, LIVE_EVERY_MS).unref();
    const chats = new ChatRooms(rooms, { live: () => liveIds, passes, gated });
    setInterval(() => chats.sweep(), SWEEP_EVERY_MS).unref();
    log(`readers' terminals are open with ${rooms.length} model${rooms.length === 1 ? "" : "s"} (${list.map((e) => e.id).join(", ")}): ${LIMITS.slots} sessions each of ${LIMITS.maxSeq} positions, ${LIMITS.running} replies at a time` + (sessionsFile ? `; their addresses kept beside ${sessionsFile}` : ""));
    return chats;
  };

  return { addressOf, start };
}

module.exports = { openRooms };
