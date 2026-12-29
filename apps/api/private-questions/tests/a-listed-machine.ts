import { ed25519 } from "@noble/curves/ed25519";

export const SITE = "https://site.test";
export const START_MS = 1_800_000_000_000;
export const PIECE = "A".repeat(362) + "==";
export const NONCE = `${"B".repeat(43)}=`;

export const hash = (letter: string): string => Buffer.alloc(32, letter).toString("base64");
export const keyOf = (seed: number): Uint8Array => new Uint8Array(32).fill(seed);
const nameOf = (seed: number): string => Buffer.from(ed25519.getPublicKey(keyOf(seed))).toString("hex");

export const LISTED = Array.from({ length: 10 }, (_, at) => nameOf(at + 1));
export const askersKey = (letter: string): string => letter.repeat(43);
export const aLockedQuestion = (letter = "q", group: readonly string[] = LISTED.slice(0, 8)) => ({
  suite: "a lock",
  openings: group.map((machine) => ({ machine, exchange: "", wrappedKey: "" })),
  fingerprint: hash(letter),
  body: "",
});

export function joinFor(machine: string, { at = Date.now() / 1000, site = SITE, signer = machine } = {}) {
  const time = Buffer.alloc(8);
  time.writeBigUInt64LE(BigInt(Math.floor(at)));
  const words = Buffer.concat([Buffer.from("neuron-private-machine-v1 join"), time, Buffer.from(site)]);
  const signature = new Uint8Array(ed25519.sign(words, keyOf(LISTED.indexOf(signer) + 1)));
  return { machine, at: Math.floor(at), signature };
}
