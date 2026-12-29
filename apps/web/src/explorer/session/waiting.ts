import { num } from "../format/numbers.ts";
import { DEVNET, networkName } from "../network/endpoint.ts";
import type { Explorer } from "./explorer.ts";
import { publish } from "./publish.ts";
import type { Route } from "./route.ts";
import type { NetworkKind } from "./screen.ts";

export function titleOf({ state, live, directory }: Explorer, route: Route): string {
  switch (route.name) {
    case "block":
      return /^\d{1,15}$/.test(route.arg) ? `Block ${num(Number(route.arg))}` : "Block";
    case "tx":
      return "Transaction";
    case "address":
      return directory.label(route.arg) || "Address";
    case "home":
      return networkName(state.endpoint, live);
  }
}

function kindOf({ state, live }: Explorer): NetworkKind {
  if (state.endpoint === live) return "live";
  return state.endpoint === DEVNET ? "devnet" : "other";
}

const HOME_SECTIONS: Readonly<Record<NetworkKind, number>> = { live: 5, devnet: 3, other: 2 };

export function showWaiting(explorer: Explorer, route: Route): void {
  const network = kindOf(explorer);
  const title = titleOf(explorer, route);
  const sections = route.name === "home" ? HOME_SECTIONS[network] : 1;
  publish(explorer, { kind: "waiting", route, title, network }, sections);
}
