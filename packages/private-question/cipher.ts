import type { Bytes } from "./bytes.ts";
import { textBytes } from "./bytes.ts";
import { PrivateQuestionError } from "./errors.ts";

const COUNTER_AT = 4;
const NONCE_BYTES = 12;

export async function deriveKey(secret: Bytes, salt: Bytes, use: string): Promise<Bytes> {
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: textBytes(use) }, base, 256);
  return new Uint8Array(bits);
}

export const digestOf = async (content: Bytes): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest("SHA-256", content));

function nonceFor(count: number): Bytes {
  const nonce = new Uint8Array(NONCE_BYTES);
  new DataView(nonce.buffer).setBigUint64(COUNTER_AT, BigInt(count));
  return nonce;
}

const cipherKey = (key: Bytes, use: "encrypt" | "decrypt") => crypto.subtle.importKey("raw", key, "AES-GCM", false, [use]);

export async function sealBytes(key: Bytes, count: number, plain: Bytes): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonceFor(count) }, await cipherKey(key, "encrypt"), plain));
}

export async function openBytes(key: Bytes, count: number, sealed: Bytes): Promise<Bytes> {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonceFor(count) }, await cipherKey(key, "decrypt"), sealed));
  } catch (cause) {
    throw new PrivateQuestionError("damaged", { cause });
  }
}
