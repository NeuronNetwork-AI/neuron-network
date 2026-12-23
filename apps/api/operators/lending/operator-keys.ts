import { PublicKey } from "@solana/web3.js";

export function operatorKeys(text: string | undefined): string[] {
  const keys = new Set<string>();
  for (const [i, word] of String(text || "").split(/[\s,]+/).filter(Boolean).entries()) {
    try {
      keys.add(new PublicKey(word).toBase58());
    } catch {
      throw new Error(`LANE_OPERATORS lists operators' keys, and number ${i + 1} in the list isn't a key`);
    }
  }
  return [...keys];
}
