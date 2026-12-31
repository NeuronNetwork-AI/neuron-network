import type { Link } from "../../desk/state.ts";

export const LIVE_LABELS: Readonly<Record<Link, string>> = {
  connecting: "Connecting",
  live: "Live on testnet",
  down: "Can't reach it",
  closed: "Closed",
};

export function liveClass(base: string, link: Link): string {
  if (link === "live") return `${base} is-live`;
  return link === "down" ? `${base} is-down` : base;
}
