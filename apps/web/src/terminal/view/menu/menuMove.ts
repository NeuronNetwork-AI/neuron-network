import { wrapped } from "../../composer/keys.ts";

export function menuMove(key: string, at: number, count: number): number | "close" | null {
  if (key === "ArrowDown") return wrapped(at, 1, count);
  if (key === "ArrowUp") return wrapped(at, -1, count);
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return key === "Escape" ? "close" : null;
}
