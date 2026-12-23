import fs from "node:fs";
import path from "node:path";
import { laneModelsAt, machinesAt } from "./lane-node.ts";

const KEPT_MS = 5000;

type Offered = { id: string; name: string; line: string };
type ListedModel = Offered & { address: string; hosts: number | null; bytes: number | null };
export type ModelList = { window: number | null; models: ListedModel[] };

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

export function openModelList<Entry extends Offered>({ offered, addressOf, nodeUrl, lane, filesDir, now = Date.now }: ListOptions<Entry>): () => Promise<ModelList> {
  let kept: { at: number; list: ModelList } | null = null;

  const readList = async (): Promise<ModelList> => {
    const live = lane ? new Set((await laneModelsAt(nodeUrl())).map(({ model }) => model)) : null;
    const machines = lane ? await machinesAt(nodeUrl()).catch(() => null) : null;
    const counts = machines?.value;
    const models = offered
      .map((entry) => ({ entry, address: addressOf(entry) }))
      .filter(({ address }) => !live || live.has(address))
      .map(({ entry: { id, name, line }, address }) => ({ id, name, line, address, hosts: counts ? counts[address] || 0 : null, bytes: fileSize(path.join(filesDir, `${address}.nllm`)) }));
    return { window: machines ? machines.withinSecs : null, models };
  };

  return async () => {
    if (!kept || now() - kept.at > KEPT_MS) {
      const list = await readList();
      kept = { at: now(), list };
    }
    return kept.list;
  };
}
