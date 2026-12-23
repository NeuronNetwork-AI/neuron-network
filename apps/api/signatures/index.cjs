"use strict";

const { PublicKey } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");

/** The 32 bytes of a wallet address, or null. */
function walletBytes(address) {
  try {
    return typeof address === "string" && address.length <= 44 ? new PublicKey(address).toBytes() : null;
  } catch (_) {
    return null;
  }
}

/** Whether `signature` (base64, 64 bytes) is `wallet`'s Ed25519 signature of `message`. */
function verifySignature(message, signature, wallet) {
  const key = walletBytes(wallet);
  if (!key || typeof signature !== "string" || signature.length > 100) return false;
  const sig = Buffer.from(signature, "base64");
  if (sig.length !== 64) return false;
  try {
    return ed25519.verify(sig, Buffer.from(message, "utf8"), key, { zip215: false });
  } catch (_) {
    return false;
  }
}

module.exports = { walletBytes, verifySignature };
