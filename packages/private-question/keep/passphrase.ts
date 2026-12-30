import type { Bytes } from "../bytes.ts";
import { textBytes } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";

const ROUNDS = 600_000;
export const SHORTEST_PASSPHRASE = 12;

export const isLongEnough = (passphrase: string): boolean => [...passphrase.normalize("NFKC")].length >= SHORTEST_PASSPHRASE;

export async function keyFrom(passphrase: string, salt: Bytes): Promise<Bytes> {
  if (!isLongEnough(passphrase)) throw new PrivateQuestionError("short-passphrase");
  const typed = await crypto.subtle.importKey("raw", textBytes(passphrase.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ROUNDS }, typed, 256);
  return new Uint8Array(bits);
}
