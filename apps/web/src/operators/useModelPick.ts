import { useEffect, useState } from "react";
import { useServices } from "../page/services.ts";
import { loadChainModels } from "./chainModels.ts";
import type { ChainModel } from "./chainModels.ts";

export type ModelPick = {
  readonly models: readonly ChainModel[];
  readonly picked: readonly string[];
  readonly note: string;
  readonly toggle: (address: string) => void;
};

function useHostableModels(): readonly ChainModel[] {
  const { server } = useServices();
  const [models, setModels] = useState<readonly ChainModel[]>([]);
  useEffect(() => {
    void loadChainModels(server).then((found) => {
      if (found.length >= 2) setModels(found);
    });
  }, [server]);
  return models;
}

export function useModelPick(): ModelPick {
  const models = useHostableModels();
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState("");
  const picked = models.map((model) => model.address).filter((address) => !dropped.has(address));
  const toggle = (address: string) => {
    const isLast = picked.length === 1 && picked[0] === address;
    setNote(isLast ? "A machine hosts at least one model." : "");
    if (isLast) return;
    const next = new Set(dropped);
    if (!next.delete(address)) next.add(address);
    setDropped(next);
  };
  return { models, picked, note, toggle };
}
