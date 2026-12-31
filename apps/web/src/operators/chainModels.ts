import { isRecord } from "../server/records.ts";
import type { Server } from "../server/Server.ts";
import { listIn, numberOr } from "./fields.ts";

const CALL = { path: "/feed/models", timeoutMs: 10_000 };

export type ChainModel = {
  readonly address: string;
  readonly name: string;
  readonly bytes: number | null;
};

function parseChainModel(model: unknown): ChainModel[] {
  if (!isRecord(model)) return [];
  const { address, name, bytes } = model;
  if (typeof address !== "string" || typeof name !== "string" || !address || !name) return [];
  return [{ address, name, bytes: numberOr(bytes, null) }];
}

export async function loadChainModels(server: Server): Promise<readonly ChainModel[]> {
  try {
    const response = await server.read(CALL);
    if (!response.ok) return [];
    const answer: unknown = await response.json();
    return isRecord(answer) ? listIn(answer["models"]).flatMap(parseChainModel) : [];
  } catch {
    return [];
  }
}
