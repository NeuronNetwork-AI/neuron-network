"use strict";

const fs = require("fs");
const { PublicKey } = require("@solana/web3.js");

/** The machines the team lets answer private chats, read from `file`, which holds
 *  { "machines": ["<key>", ...] }: each a machine's key as `neuron-node write` prints it. The file
 *  is read again whenever it changes, so a key added or taken off counts from the next private
 *  message. The function it gives back returns a Set of the keys, or throws saying what is wrong
 *  with the file. */
function approvedMachines(file) {
  let kept = null;
  return () => {
    const { mtimeMs, size } = fs.statSync(file);
    if (kept && kept.mtimeMs === mtimeMs && kept.size === size) return kept.keys;
    const keys = machineKeys(JSON.parse(fs.readFileSync(file, "utf8")), file);
    kept = { mtimeMs, size, keys };
    return keys;
  };
}

function machineKeys(said, file) {
  const list = said && typeof said === "object" && !Array.isArray(said) ? said.machines : null;
  if (!Array.isArray(list)) throw new Error(`${file} lists the approved machines as { "machines": [keys] }`);
  return new Set(list.map((word) => machineKey(word, file)));
}

function machineKey(word, file) {
  const refused = new Error(`${file}: ${JSON.stringify(word)} isn't a machine's key`);
  if (typeof word !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(word)) throw refused;
  try {
    return new PublicKey(word).toBase58();
  } catch {
    throw refused;
  }
}

module.exports = { approvedMachines };
