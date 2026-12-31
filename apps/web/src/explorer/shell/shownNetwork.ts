import { DEVNET } from "../network/endpoint.ts";
import type { Network } from "../session/board.ts";

export type NetName = "live" | "devnet" | "other" | "";

export function netNameOf(network: Network): NetName {
  if (network.endpoint === network.live) return "live";
  return network.endpoint === DEVNET ? "devnet" : "";
}

export function isHiddenBySync(network: Network | null, net: NetName): boolean {
  return network !== null && netNameOf(network) !== net;
}

export function isPressed(network: Network | null, net: "live" | "devnet" | "other"): boolean {
  if (!network) return false;
  const shown = netNameOf(network);
  return net === "other" ? shown === "" : shown === net;
}
