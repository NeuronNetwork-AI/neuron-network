import { PublicKey } from "@solana/web3.js";

export function isAddress(text: string): boolean {
  try {
    return new PublicKey(text) instanceof PublicKey;
  } catch {
    return false;
  }
}
