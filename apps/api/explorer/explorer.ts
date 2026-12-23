import { Reads } from "./reads.ts";
import type { NodeAnswer, NodeCall } from "./reads.ts";
import type { ChainInfo } from "./schemas.ts";

const NODE_WAIT_MS = 10_000;

export type WatchedChain = { url: () => string; node: () => unknown; info: () => ChainInfo };
export type Explorer = Pick<Reads, "answer" | "cost" | "info" | "stats">;

export function openExplorer(chain: WatchedChain): Explorer {
  const ask = async (calls: NodeCall[]): Promise<(NodeAnswer | undefined)[]> => {
    const r = await fetch(chain.url(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(calls), signal: AbortSignal.timeout(NODE_WAIT_MS) });
    const got = (await r.json()) as NodeAnswer | NodeAnswer[];
    const byId = new Map((Array.isArray(got) ? got : [got]).map((a) => [a.id, a]));
    return calls.map((c) => byId.get(c.id));
  };
  return new Reads({ ask, node: chain.node, info: chain.info }).start();
}
