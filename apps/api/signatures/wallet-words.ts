import { randomBytes } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import type { WordsToSign } from "./schemas.ts";

const CHAIN = "urn:neuron:chain:";
const MOST_BYTES = 1_000;
const NONCE_BYTES = 8;
export const WORDS_COUNT_MS = 5 * 60_000;

export type WalletWords = { site: string; wallet: string; statement: string; nonce: string; issuedAt: string; expiresAt: string; chain: string };
type Saying = Pick<WalletWords, "site" | "wallet" | "statement" | "chain"> & { now: number };

const isoTime = (ms: number): string => new Date(ms).toISOString();
const domainOf = (site: string): string => site.slice(site.indexOf("://") + "://".length);

export function newWords({ now, ...saying }: Saying): WalletWords {
  return { ...saying, nonce: randomBytes(NONCE_BYTES).toString("hex"), issuedAt: isoTime(now), expiresAt: isoTime(now + WORDS_COUNT_MS) };
}

export function wordsToSign({ site, wallet, statement, nonce, issuedAt, expiresAt, chain }: WalletWords): WordsToSign {
  const signIn = { domain: domainOf(site), address: wallet, statement, uri: site, version: "1" as const, nonce, issuedAt, expirationTime: expiresAt, resources: [`${CHAIN}${chain}`] };
  const lines = [
    `${signIn.domain} wants you to sign in with your Solana account:`,
    wallet,
    "",
    statement,
    "",
    `URI: ${site}`,
    `Version: ${signIn.version}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
    `Expiration Time: ${expiresAt}`,
    "Resources:",
    `- ${CHAIN}${chain}`,
  ];
  return { sign: lines.join("\n"), signIn };
}

function isAddress(text: string): boolean {
  try {
    return new PublicKey(text).toBase58() === text;
  } catch {
    return false;
  }
}

function isTime(text: string): boolean {
  const ms = Date.parse(text);
  return !Number.isNaN(ms) && isoTime(ms) === text;
}

function fieldsIn(text: string): WalletWords {
  const lines = text.split("\n");
  const after = (line: number, name: string): string => (lines[line] ?? "").slice(name.length);
  return {
    wallet: after(1, ""),
    statement: after(3, ""),
    site: after(5, "URI: "),
    nonce: after(7, "Nonce: "),
    issuedAt: after(8, "Issued At: "),
    expiresAt: after(9, "Expiration Time: "),
    chain: after(11, `- ${CHAIN}`),
  };
}

export function readWords(text: unknown): WalletWords | null {
  if (typeof text !== "string" || Buffer.byteLength(text) > MOST_BYTES) return null;
  const words = fieldsIn(text);
  const isFilled = Object.values(words).every(Boolean);
  const holds = isFilled && isAddress(words.wallet) && isTime(words.issuedAt) && isTime(words.expiresAt);
  return holds && wordsToSign(words).sign === text ? words : null;
}
