import { isRecord } from "../server/records.ts";
import type { Computer } from "./computers.ts";

export function computerNamedIn(platform: string): Computer {
  const named = platform.toLowerCase();
  if (named.includes("win")) return "windows";
  return named.includes("mac") ? "mac" : "linux";
}

export function guessComputer(): Computer {
  const hints: unknown = Reflect.get(navigator, "userAgentData");
  const hinted = isRecord(hints) && typeof hints["platform"] === "string" ? hints["platform"] : "";
  return computerNamedIn(`${hinted} ${navigator.platform || ""} ${navigator.userAgent || ""}`);
}
