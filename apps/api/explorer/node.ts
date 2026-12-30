import type { Ask, ReadAnswer } from "./lookup.ts";

const NODE_WAIT_MS = 10_000;
const LARGEST_U64 = 2n ** 64n - 1n;
const ROUNDED_RENT = `"rentEpoch":${JSON.stringify(Number(LARGEST_U64))}`;
const WHOLE_RENT = `"rentEpoch":${LARGEST_U64}`;

type NodeAnswer = { id: unknown; result?: unknown; error?: unknown };

function readAnswer({ result, error }: NodeAnswer): ReadAnswer {
  if (error) return { error };
  return { json: JSON.stringify(result ?? null).replaceAll(ROUNDED_RENT, WHOLE_RENT) };
}

export function askNode(url: () => string, giveUpAfter = (ms: number): AbortSignal => AbortSignal.timeout(ms)): Ask {
  return async (calls) => {
    const answer = await fetch(url(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }))),
      signal: giveUpAfter(NODE_WAIT_MS),
    });
    const said = (await answer.json()) as NodeAnswer | NodeAnswer[];
    const byId = new Map([said].flat().map((one) => [one.id, one]));
    return calls.map((_, id) => {
      const one = byId.get(id);
      return one && readAnswer(one);
    });
  };
}
