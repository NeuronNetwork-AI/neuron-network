const NODE_WAIT_MS = 10_000;
const LARGEST = 2n ** 64n - 1n;
const ROUNDED_RENT = `"rentEpoch":${JSON.stringify(Number(LARGEST))}`;
const WHOLE_RENT = `"rentEpoch":${LARGEST}`;

export type Call = [method: string, params: unknown];
export type ReadAnswer = { json: string } | { error: unknown };
export type Ask = (calls: Call[]) => Promise<(ReadAnswer | undefined)[]>;

type NodeAnswer = { id: unknown; result?: unknown; error?: unknown };

function readAnswer({ result, error }: NodeAnswer): ReadAnswer {
  if (error) return { error };
  return { json: JSON.stringify(result ?? null).replaceAll(ROUNDED_RENT, WHOLE_RENT) };
}

export function askNode(url: () => string): Ask {
  return async (calls) => {
    const answer = await fetch(url(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }))),
      signal: AbortSignal.timeout(NODE_WAIT_MS),
    });
    const said = (await answer.json()) as NodeAnswer | NodeAnswer[];
    const byId = new Map([said].flat().map((one) => [one.id, one]));
    return calls.map((_, id) => {
      const one = byId.get(id);
      return one && readAnswer(one);
    });
  };
}
