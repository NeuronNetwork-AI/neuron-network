"use strict";

const { PublicKey } = require("@solana/web3.js");
const { DONE } = require("../../../packages/lane-client/lane.cjs");

/** The story session at `address` on `chain`, ready for the next turn: an answer a stop cut
 *  short is finished first (a session can't be rewound mid-answer). Null if it's gone, or
 *  doesn't start with `systemIds` (the cast changed): a new one is made then. */
async function reattach(Session, chain, address, systemIds) {
  const session = await Session.attach(chain.llm, chain.model, new PublicKey(address));
  let st;
  try {
    st = await session.read();
  } catch (_) {
    return null;
  }
  if (st.done === DONE.running) {
    await session.run({ onTokens: () => {} });
    st = await session.read();
  }
  if (st.tokens.length < systemIds.length || systemIds.some((t, i) => st.tokens[i] !== t)) {
    await session.close().catch(() => {});
    return null;
  }
  return session;
}

/** How many of `tokens` it takes to cover the first `chars` characters of their text. */
function tokensFor(session, tokens, chars) {
  const want = Buffer.byteLength(session.text(tokens).slice(0, chars));
  let bytes = 0;
  for (let k = 0; k < tokens.length; k++) {
    if (bytes >= want) return k;
    bytes += session.model.vocab[tokens[k]].length;
  }
  return tokens.length;
}

module.exports = { reattach, tokensFor };
