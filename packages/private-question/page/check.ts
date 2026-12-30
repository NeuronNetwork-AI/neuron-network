import { joinBytes, toHex } from "../bytes.ts";
import type { Bytes } from "../bytes.ts";
import { Unreachable } from "../post.ts";
import { whyNotPage } from "./judge.ts";
import type { PageRules, WhyNotPage } from "./judge.ts";
import { policyFor } from "./policy.ts";

const DEADLINE_MS = 30_000;
const LARGEST_PAGE = 1_000_000;
const AS_SERVED_NOW = { cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" } as const;

export type PageToCheck = { readonly url: string; readonly rules: PageRules; readonly version: number };
export type CheckedPage =
  | { readonly verdict: "approved"; readonly fingerprint: string; readonly html: string; readonly policy: string }
  | { readonly verdict: WhyNotPage; readonly fingerprint: string };

async function readUpTo(limit: number, body: ReadableStream<Uint8Array>): Promise<Bytes> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of body) {
    size += part.length;
    if (size > limit) throw new Error("The page is too large.");
    parts.push(part);
  }
  return joinBytes(...parts);
}

async function read(url: string): Promise<Bytes> {
  const answer = await fetch(url, { ...AS_SERVED_NOW, signal: AbortSignal.timeout(DEADLINE_MS) });
  if (!answer.ok || !answer.body) throw new Error(`The server answered ${answer.status}.`);
  return readUpTo(LARGEST_PAGE, answer.body);
}

const fingerprintOf = async (page: Bytes): Promise<string> => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", page)));

export async function checkPage({ url, rules, version }: PageToCheck): Promise<CheckedPage> {
  const page = await read(url).catch((cause: unknown) => {
    throw new Unreachable(`The page at ${new URL(url).host} can't be read.`, { cause });
  });
  const fingerprint = await fingerprintOf(page);
  const why = whyNotPage(fingerprint, rules, version);
  if (why) return { verdict: why, fingerprint };
  const html = new TextDecoder().decode(page);
  return { verdict: "approved", fingerprint, html, policy: await policyFor(html) };
}
