"use strict";

const { Connection, PublicKey } = require("@solana/web3.js");
const { Pages, loadKey, hostOf, PROGRAM_ID } = require("./pages.cjs");

/** Starts posting the record at `file` to Solana. Throws if something it needs is missing. */
function openPages({ file, url, key, id, program, log, priority, say = (m) => console.error(m) }) {
  if (!url || !key) throw new Error("PAGES_RPC_URL and the recorder's key (PAGES_KEY or PAGES_KEYPAIR) have to be set");
  const pages = new Pages({
    file,
    connection: new Connection(url, "confirmed"),
    recorder: loadKey(key),
    id,
    programId: new PublicKey(program || PROGRAM_ID.toBase58()),
    log,
    priority,
    say,
  });
  say(`the story's pages go to record ${pages.record.toBase58()} on ${hostOf(url)}, signed by ${pages.recorder.publicKey.toBase58()}`);
  return pages.start();
}

module.exports = { openPages };
