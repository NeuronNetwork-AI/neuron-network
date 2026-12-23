import { PublicKey } from "@solana/web3.js";

export function operatorKeys(text: string | undefined): string[] {
  const keys = new Set<string>();
  for (const word of String(text || "").split(/[\s,]+/).filter(Boolean)) {
    try {
      keys.add(new PublicKey(word).toBase58());
    } catch {
      throw new Error(`LANE_OPERATORS lists operators' keys, and ${JSON.stringify(word)} isn't a key`);
    }
  }
  return [...keys];
}
