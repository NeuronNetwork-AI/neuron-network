import fs from "node:fs";
import path from "node:path";
import { laneModelsAt, machinesAt } from "./lane-node.ts";
import type { LiveModel } from "./lane-node.ts";
import type { ModelList } from "./schemas.ts";

const KEPT_MS = 5000;

type Offered = { id: string; name: string; line: string };
type Listed = ModelList["models"][number];

type ListOptions<Entry extends Offered> = {
  offered: Entry[];
  addressOf: (entry: Entry) => string;
  nodeUrl: () => string;
  lane: boolean;
  filesDir: string;
  now?: () => number;
};

function fileSize(file: string): number | null {
  try {
    return fs.statSync(file).size;
  } catch {
    return null;
  }
}

/** The name of a model the team's list doesn't name: the start and end of its address. */
export function plainName(address: string): string {
  return `Model ${address.slice(0, 4)}…${address.slice(-4)}`;
}

export function openModelList<Entry extends Offered>({ offered, addressOf, nodeUrl, lane, filesDir, now = Date.now }: ListOptions<Entry>): () => Promise<ModelList> {
  let kept: { at: number; list: ModelList } | null = null;
  const named = offered.map((entry) => ({ entry, address: addressOf(entry) }));
  // A model placed at genesis has no length on the chain, and the server always has its file.
  const sizeOf = (address: string, onChain?: LiveModel) => onChain?.length ?? fileSize(path.join(filesDir, `${address}.nllm`));

  const readList = async (): Promise<ModelList> => {
    const live = lane ? await laneModelsAt(nodeUrl()) : null;
    const machines = lane ? await machinesAt(nodeUrl()).catch(() => null) : null;
    const counts = machines?.value;
    const hostsOf = (address: string) => (counts ? counts[address] || 0 : null);
    const withEntry = (address: string, { id, name, line }: Entry, onChain?: LiveModel): Listed => ({ id, name, line, address, chat: true, hosts: hostsOf(address), bytes: sizeOf(address, onChain) });
    if (!live) return { window: null, models: named.map(({ entry, address }) => withEntry(address, entry)) };
    const onChain = new Map(live.map((model) => [model.model, model]));
    const listed = named.filter(({ address }) => onChain.has(address)).map(({ entry, address }) => withEntry(address, entry, onChain.get(address)));
    const hasEntry = new Set(named.map(({ address }) => address));
    const unnamed = live
      .filter(({ model }) => !hasEntry.has(model))
      .map((found): Listed => ({ id: found.model, name: plainName(found.model), line: "", address: found.model, chat: false, hosts: hostsOf(found.model), bytes: sizeOf(found.model, found) }));
    return { window: machines ? machines.withinSecs : null, models: [...listed, ...unnamed] };
  };

  return async () => {
    if (!kept || now() - kept.at > KEPT_MS) {
      const list = await readList();
      kept = { at: now(), list };
    }
    return kept.list;
  };
}
