import { isRecord } from "../server/records.ts";
import type { Server } from "../server/Server.ts";
import { listIn, numberOr, textOr } from "./fields.ts";

const CALL = { path: "/feed/chat", timeoutMs: 10_000 };

export type HolderRule = {
  readonly minUsd: number | null;
  readonly minFrom: string | null;
};

export function parseHolderRule(answer: unknown): HolderRule | null {
  const models = listIn(isRecord(answer) ? answer["models"] : null);
  const held = models.filter(isRecord).find((model) => Boolean(model["holders"]));
  if (!held) return null;
  return { minUsd: numberOr(held["minUsd"], null), minFrom: textOr(held["minFrom"], null) };
}

export async function loadHolderRule(server: Server): Promise<HolderRule | null> {
  try {
    const response = await server.read(CALL);
    return response.ok ? parseHolderRule(await response.json()) : null;
  } catch {
    return null;
  }
}

function dollars(value: number): string {
  return `$${Number.isInteger(value) ? value : value.toFixed(2)}`;
}

function utcTime(iso: string): string {
  const time = new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });
  return `${time} UTC`;
}

export function minimumText({ minUsd, minFrom }: HolderRule, now: number): string {
  if (!minUsd) return "Any amount counts.";
  const keep = `${dollars(minUsd)} of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops.`;
  if (!minFrom || Date.parse(minFrom) <= now) return `Hold ${keep}`;
  return `From ${utcTime(minFrom)}, hold ${keep} Until then any amount counts.`;
}
