"use strict";

// A private question in the shape `neuron-node write` takes work in: a model lane conversation
// waiting on an Ask, as its account's bytes (apps/chain/sequencer/src/lane.rs, Conversation::pack_into,
// which has the table of offsets). A machine needs nothing else to write the answer, so the
// question can reach it without the conversation ever being on the chain.

const HEADER = 192;
const MAGIC = Buffer.from("NLC1");
const VERSION = 1;
const WAITING = 1;

/**
 * The bytes of a conversation that holds `tokens` and waits for an answer of up to `maxNew` more.
 * `owner` and `model` are 32-byte keys; `id` and `rng` are BigInts, `rng` not zero (the engine's
 * random state starts from it); `sampling` is { temp, minP, repeat, repeatWindow } in 16.16.
 */
function waitingConversation({ owner, model, id, vocab, bos, sampling, rng, requestSlot, maxNew, tokens }) {
  if (rng === 0n) throw new Error("private: a conversation's random state can't be zero");
  const capacity = tokens.length + maxNew;
  const d = Buffer.alloc(HEADER + 4 * capacity);
  MAGIC.copy(d, 0);
  d[4] = VERSION;
  d[5] = WAITING;
  Buffer.from(owner).copy(d, 8);
  Buffer.from(model).copy(d, 40);
  d.writeBigUInt64LE(id, 72);
  d.writeUInt32LE(capacity, 80);
  d.writeUInt32LE(tokens.length, 84);
  d.writeUInt32LE(vocab, 92);
  d.writeUInt32LE(bos, 96);
  d.writeUInt32LE(sampling.temp, 100);
  d.writeUInt32LE(sampling.minP, 104);
  d.writeUInt32LE(sampling.repeat, 108);
  d.writeUInt32LE(sampling.repeatWindow, 112);
  d.writeBigUInt64LE(rng, 120);
  d.writeBigUInt64LE(BigInt(requestSlot), 128);
  d.writeUInt32LE(maxNew, 136);
  // What the Ask reads: every token, since nothing of it was answered before.
  d.writeUInt32LE(tokens.length, 140);
  tokens.forEach((t, i) => d.writeUInt32LE(t, HEADER + 4 * i));
  return d;
}

module.exports = { waitingConversation, HEADER };
