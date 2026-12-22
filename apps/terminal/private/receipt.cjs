"use strict";

// A receipt for each private answer. It holds a fingerprint of the question and the answer, the
// model that wrote it and the two machines that wrote it, and nothing anyone could read the words
// back from: the fingerprint is salted with 32 random bytes that only the person who asked is
// given. Whoever they show the salt, the question and the answer to can work the fingerprint out
// again and find the receipt (POST /feed/private/check).
//
// Receipts are kept in the terminal's own log, which only grows and where each entry names the
// one before (apps/terminal/record). TODO: write each receipt on the chain as well, once the chain
// has a place for a record this small. The log's entries are the shape that record would take.

const crypto = require("crypto");
const fs = require("fs");
const { Transcript, each } = require("../record/index.cjs");

const SALT_BYTES = 32;

const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const tokenBytes = (tokens) => Buffer.concat([u32(tokens.length), ...tokens.map(u32)]);

/** The fingerprint of an answer, hex: the sha256 of the salt (32 bytes), the model's address (32
 *  bytes), then the question's tokens and the answer's, each as a count and the tokens, all u32
 *  little-endian. */
function fingerprint({ salt, model, prompt, answer }) {
  if (salt.length !== SALT_BYTES || model.length !== 32) throw new Error("private: a fingerprint needs a 32-byte salt and a 32-byte model");
  return crypto.createHash("sha256").update(Buffer.concat([salt, model, tokenBytes(prompt), tokenBytes(answer)])).digest("hex");
}

const newSalt = () => crypto.randomBytes(SALT_BYTES);

/** The receipts, kept in the log at `file`. */
class Receipts {
  constructor(file, now = Date.now) {
    this.file = file;
    this.log = new Transcript(file, now);
  }

  /** Keeps a receipt for the answer with fingerprint `id`, from `model` by `machines` (two keys).
   *  Returns false when it couldn't be written. */
  add({ id, model, machines }) {
    return this.log.add({ type: "receipt", id, model, machines });
  }

  /** The receipt with fingerprint `id`, as kept ({ id, model, machines, at }), or null. */
  find(id) {
    if (typeof id !== "string" || !/^[0-9a-f]{64}$/.test(id) || !fs.existsSync(this.file)) return null;
    let found = null;
    each(this.file, (e) => {
      if (!found && e.type === "receipt" && e.id === id) found = { id: e.id, model: e.model, machines: e.machines, at: e.at };
    });
    return found;
  }
}

module.exports = { fingerprint, newSalt, Receipts, SALT_BYTES };
