import * as z from "zod/mini";
import type { Bytes } from "../bytes.ts";
import { fromBase64, toBase64 } from "../bytes.ts";
import { DIGEST, KIND } from "./entry.ts";

const DEADLINE_MS = 10_000;

export type Service = { readonly name: string; readonly ask: (method: string, params: readonly unknown[]) => Promise<unknown> };
export type Listing = ReadonlyMap<string, string>;

const content = z.pipe(
  z.tuple([z.base64(), z.literal("base64")]),
  z.transform(([data]) => data),
);
const listed = z.array(z.object({ pubkey: z.string(), account: z.object({ data: content }) }));
const accounts = z.object({ value: z.array(z.nullable(z.object({ data: content }))) });
const reply = z.object({ result: z.unknown() });

export function serviceAt(url: string): Service {
  const ask = async (method: string, params: readonly unknown[]): Promise<unknown> => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(DEADLINE_MS),
    });
    return reply.parse(await response.json()).result;
  };
  return { name: new URL(url).host, ask };
}

export async function listEntries({ ask }: Service, program: string): Promise<Listing> {
  const filters = [{ memcmp: { offset: 0, bytes: toBase64(KIND), encoding: "base64" } }];
  const found = await ask("getProgramAccounts", [program, { commitment: "finalized", encoding: "base64", dataSlice: DIGEST, filters }]);
  return new Map(listed.parse(found).map(({ pubkey, account }) => [pubkey, account.data]));
}

export async function readAccounts({ ask }: Service, addresses: readonly string[]): Promise<(Bytes | null)[]> {
  const found = await ask("getMultipleAccounts", [addresses, { commitment: "finalized", encoding: "base64" }]);
  return accounts.parse(found).value.map((account) => account && fromBase64(account.data));
}
