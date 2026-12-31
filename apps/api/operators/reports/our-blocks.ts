import type { Block, Blocks } from "./day-ends.ts";

const NODE_WAIT_MS = 5_000;
type NodeBlock = { blockhash: string; blockTime?: number | null; neuron?: { stateRoot: string } } | null | undefined;

async function askNode<Result>(url: string, method: string, params: unknown[]): Promise<Result> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(NODE_WAIT_MS) });
  return ((await r.json()) as { result: Result }).result;
}

export function ourBlocks(nodeUrl: () => string): Blocks {
  const read = async (slot: number): Promise<NodeBlock> => askNode<NodeBlock>(nodeUrl(), "getBlock", [slot, { transactionDetails: "none", rewards: false }]);
  const tip = async (): Promise<number> => askNode<number>(nodeUrl(), "getSlot", []);
  const first = async (): Promise<number> => askNode<number>(nodeUrl(), "getFirstAvailableBlock", []);
  const block = async (slot: number): Promise<Block | null> => {
    const found = await read(slot);
    return found?.neuron ? { blockhash: found.blockhash, stateRoot: found.neuron.stateRoot } : null;
  };
  const timeOf = async (slot: number): Promise<number | null> => {
    const seconds = (await read(slot))?.blockTime;
    return typeof seconds === "number" ? seconds * 1000 : null;
  };
  return { first, tip, timeOf, block };
}
