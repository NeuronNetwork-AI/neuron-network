import type { StillWanted } from "../rpc/generation.ts";

export function isStale(check: StillWanted): boolean {
  try {
    check();
    return false;
  } catch {
    return true;
  }
}
