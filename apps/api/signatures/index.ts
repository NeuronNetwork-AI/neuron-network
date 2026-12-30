import { ed25519 } from "@noble/curves/ed25519";
import { PublicKey } from "@solana/web3.js";

const ADDRESS_MAX_CHARS = 44;
const SIGNATURE_BYTES = 64;
const SIGNATURE_CHARS = 88;

export function walletBytes(address: unknown): Uint8Array | null {
  try {
    return typeof address === "string" && address.length <= ADDRESS_MAX_CHARS ? new PublicKey(address).toBytes() : null;
  } catch {
    return null;
  }
}

export function verifySignature(message: string, signature: unknown, wallet: unknown): boolean {
  const key = walletBytes(wallet);
  if (!key || typeof signature !== "string" || signature.length !== SIGNATURE_CHARS) return false;
  const bytes = Buffer.from(signature, "base64");
  const isAsEncoded = bytes.toString("base64") === signature;
  if (bytes.length !== SIGNATURE_BYTES || !isAsEncoded) return false;
  try {
    return ed25519.verify(bytes, Buffer.from(message, "utf8"), key, { zip215: false });
  } catch {
    return false;
  }
}

export { WordsToSign } from "./schemas.ts";
export { newWords, readWords, WORDS_COUNT_MS, wordsToSign } from "./wallet-words.ts";
export type { WalletWords } from "./wallet-words.ts";
