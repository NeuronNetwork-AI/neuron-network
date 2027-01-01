const LOOKUP_MS = 5000;

type NodeAnswer<Result> = { result: Result; error?: undefined } | { result?: undefined; error: { code?: number; message: string } };
export type LiveModel = { model: string; length?: number | null };
type Machines = { withinSecs: number; value: Record<string, number> };

export async function callNode<Result>(url: string, method: string, params: unknown[], withinMs: number): Promise<NodeAnswer<Result>> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(withinMs),
  });
  return (await r.json()) as NodeAnswer<Result>;
}

export async function laneModelsAt(url: string): Promise<LiveModel[]> {
  const { result, error } = await callNode<{ value: { live: LiveModel[] } }>(url, "getLaneModels", [], LOOKUP_MS);
  if (error) throw new Error(error.message);
  return result.value.live;
}

export async function machinesAt(url: string): Promise<Machines | null> {
  const { result, error } = await callNode<Machines>(url, "getLaneHosts", [], LOOKUP_MS);
  return error ? null : result;
}
