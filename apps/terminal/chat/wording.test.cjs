"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Chats, ChatRooms, chainBackend } = require("./chats.cjs");

// A tokenizer that gives each text it reads a number of its own, from 100 on.
function counting() {
  const said = [];
  return { said, encode: async (text) => [100 + said.push(text) - 1] };
}

async function room(id, { holders = false, address = `Address-of-${id}` } = {}) {
  const enc = counting();
  const vocab = [[], [], Buffer.from("h"), Buffer.from("i"), Buffer.from([0xf0, 0x9f]), Buffer.from([0x99, 0x82])];
  const backend = chainBackend({ chain: () => null, info: { name: "smollm2-360m-instruct", vocab, bos: 1, max_seq: 1024, chat_first: "system\n", chat_reply: "" }, enc, Session: {}, modelAt: async () => ({}) });
  await backend.init();
  return { enc, room: { id, name: id.toUpperCase(), line: "", holders, chats: new Chats(backend), ...(address ? { address: () => address } : {}) } };
}

test("a private question reads as a chat's first message does: the system message, then the message as a turn", async () => {
  const { enc, room: small } = await room("small");
  const rooms = new ChatRooms([small], { live: () => new Set(["small"]) });
  const wording = rooms.wording("small");
  assert.deepEqual([wording.id, wording.address, wording.vocab, wording.bos, wording.maxSeq], ["small", "Address-of-small", 6, 1, 1024]);
  assert.deepEqual(await wording.prompt("Hi"), [1, 100, 101]);
  assert.deepEqual(enc.said, ["system\nYou are a helpful AI assistant named SmolLM, trained by Hugging Face. Keep your answers short and clear.", "<|im_end|>\n<|im_start|>user\nHi<|im_end|>\n<|im_start|>assistant\n"]);
  assert.equal(wording.words([2, 3, 4, 5]), "hi🙂", "a character split over pieces reads whole");
});

test("a model is worded by its address too, for checking a receipt", async () => {
  const [{ room: small }, { room: big }] = await Promise.all([room("small"), room("big")]);
  const rooms = new ChatRooms([small, big], { live: () => new Set(["small", "big"]) });
  assert.equal(rooms.wordingAt("Address-of-big").id, "big");
  assert.equal(rooms.wordingAt("Address-of-nothing"), null);
});

test("a model that isn't running, is kept for holders or can't say where it is gets no private questions", async () => {
  const [{ room: off }, { room: kept }, { room: nowhere }] = await Promise.all([room("off"), room("kept", { holders: true }), room("nowhere", { address: null })]);
  const passes = { check: async () => {}, sweep() {} };
  const rooms = new ChatRooms([off, kept, nowhere], { live: () => new Set(["kept", "nowhere"]), passes });
  assert.deepEqual(["off", "kept", "nowhere", "missing"].map((id) => rooms.wording(id)), [null, null, null, null]);
});
