import { isRecord } from "../server/records.ts";
import type { Server } from "../server/Server.ts";

const CALL = { path: "/feed/models", timeoutMs: 10_000 };
const SECONDS_IN_MINUTE = 60;

export type HostedModel = {
  readonly id: string;
  readonly name: string;
  readonly line: string;
  readonly chat?: boolean;
  readonly hosts: number | null;
};

export type ModelList = {
  readonly kind: "listed";
  readonly models: readonly HostedModel[];
  readonly countedOverMinutes: number | null;
};

export type ModelListAnswer = ModelList | { readonly kind: "not-listed" | "unreachable" };

const UNREACHABLE = { kind: "unreachable" } as const;

function isHostedModel(model: unknown): model is HostedModel {
  if (!isRecord(model)) return false;
  const { id, name, line, chat, hosts } = model;
  const isNamed = [id, name, line].every((text) => typeof text === "string");
  const saysChat = chat === undefined || typeof chat === "boolean";
  return isNamed && saysChat && (hosts === null || typeof hosts === "number");
}

function minutesOf(seconds: unknown): number | null {
  return typeof seconds === "number" && seconds > 0
    ? Math.round(seconds / SECONDS_IN_MINUTE)
    : null;
}

export function parseModelList(answer: unknown): ModelListAnswer {
  if (!isRecord(answer) || !Array.isArray(answer["models"])) return UNREACHABLE;
  const models: unknown[] = answer["models"];
  if (!models.every(isHostedModel)) return UNREACHABLE;
  return { kind: "listed", models, countedOverMinutes: minutesOf(answer["window"]) };
}

export async function loadModelList(server: Server): Promise<ModelListAnswer> {
  try {
    const response = await server.read(CALL);
    if (response.status === 404) return { kind: "not-listed" };
    return response.ok ? parseModelList(await response.json()) : UNREACHABLE;
  } catch {
    return UNREACHABLE;
  }
}
