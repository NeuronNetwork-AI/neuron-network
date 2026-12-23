import type { Place } from "../network/endpoint.ts";
import type { Stores } from "../network/choice.ts";
import type { Sha256 } from "../reads/pqKey.ts";
import type { Fetch } from "./watchedFetch.ts";

export type World = {
  readonly fetch: Fetch;
  readonly place: Place;
  readonly stores: Stores;
  readonly sha256: Sha256 | undefined;
  readonly view: () => HTMLElement | null;
};

const GIVE_UP_MS = 10_000;

export function deadline(): AbortSignal | null {
  return "timeout" in AbortSignal ? AbortSignal.timeout(GIVE_UP_MS) : null;
}

export function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const browserSha256: Sha256 = async (bytes) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
