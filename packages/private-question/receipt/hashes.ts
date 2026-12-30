import type { Bytes } from "../bytes.ts";
import { joinBytes, textBytes } from "../bytes.ts";
import { digestOf } from "../cipher.ts";

type Use = "question" | "request" | "answer" | "rest" | "leaf" | "signature";

export const labelFor = (use: Use): Bytes => textBytes(`neuron-private-receipt-v1 ${use}`);

export const hashed = (use: Use, ...parts: readonly Uint8Array[]): Promise<Bytes> => digestOf(joinBytes(labelFor(use), ...parts));

export async function salted(salt: Bytes, use: Use, ...parts: readonly Uint8Array[]): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", salt, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, joinBytes(labelFor(use), ...parts)));
}
