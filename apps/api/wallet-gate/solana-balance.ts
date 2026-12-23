import { type Fetch, fieldOf, messageOf } from "./outside.ts";
import { AMOUNT, coveredBy } from "./token-accounts.ts";

const ANSWER_MS = 8000;

export type ToldBalance = { amount: bigint; slot?: number | null | undefined; covered?: boolean | undefined };
export type ReadBalance = { amount: bigint; slot: number | null; covered: boolean };

type Ask = { rpc: string; wallet: string; mint: string; minSlot?: number | null; fetch?: Fetch };

function accountIn(entry: unknown, { wallet, mint }: Ask): { address: unknown; amount: bigint } {
  const info = fieldOf(fieldOf(fieldOf(fieldOf(entry, "account"), "data"), "parsed"), "info");
  const amount = fieldOf(fieldOf(info, "tokenAmount"), "amount");
  if (fieldOf(info, "mint") !== mint || fieldOf(info, "owner") !== wallet || typeof amount !== "string" || !AMOUNT.test(amount)) throw new Error("Solana: not a token account for this mint");
  return { address: fieldOf(entry, "pubkey"), amount: BigInt(amount) };
}

export async function readBalance(ask: Ask): Promise<ReadBalance> {
  const { rpc, wallet, mint, minSlot = null, fetch = globalThis.fetch } = ask;
  const r = await fetch(rpc, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner", params: [wallet, { mint }, { encoding: "jsonParsed", commitment: "confirmed", ...(minSlot === null ? {} : { minContextSlot: minSlot }) }] }),
    signal: AbortSignal.timeout(ANSWER_MS),
  });
  if (!r.ok) throw new Error(`Solana answered ${r.status}`);
  const body: unknown = await r.json();
  const error = fieldOf(body, "error");
  const result = fieldOf(body, "result");
  const listed = fieldOf(result, "value");
  if (error || !Array.isArray(listed)) throw new Error(`Solana: ${error ? messageOf(error) : "no answer"}`);
  const accounts = listed.map((entry: unknown) => accountIn(entry, ask));
  const slot = fieldOf(fieldOf(result, "context"), "slot");
  return {
    amount: accounts.reduce((sum, { amount }) => sum + amount, 0n),
    slot: typeof slot === "number" && Number.isInteger(slot) ? slot : null,
    covered: coveredBy(wallet, mint, accounts.map(({ address }) => address).filter((address) => typeof address === "string")),
  };
}

export async function readFromFirstToAnswer(providers: { rpc: string }[], ask: Omit<Ask, "rpc">): Promise<ReadBalance> {
  let failure: unknown = new Error("no Solana provider is set");
  for (const { rpc } of providers) {
    try {
      return await readBalance({ ...ask, rpc });
    } catch (e) {
      failure = e;
    }
  }
  throw failure;
}
