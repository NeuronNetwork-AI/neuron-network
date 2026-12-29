import { networkName } from "../network/endpoint.ts";
import type { Connection } from "./board.ts";
import type { Explorer } from "./explorer.ts";
import { parseRoute } from "./route.ts";

const announced = (state: Connection["state"], name: string) => {
  if (state === "bad") return "Can't reach this network";
  return state === "live" || state === "ok" ? `Connected to ${name}` : "";
};

export function setConnection(explorer: Explorer, state: Connection["state"]): void {
  const { board, live } = explorer;
  const { endpoint, lastOk } = explorer.state;
  const name = networkName(endpoint, live);
  const said = announced(state, name) || board.state().connection.said;
  board.change({ connection: { state, name, since: lastOk, said } });
}

export function connected(explorer: Explorer): void {
  explorer.state.lastOk = Date.now();
  const isHome = parseRoute(location.hash)?.name === "home";
  setConnection(explorer, isHome ? "live" : "ok");
}

export function focusHeading({ state, board }: Explorer): void {
  if (!state.focusNext) return;
  state.focusNext = false;
  board.change({ focusRequest: board.state().focusRequest + 1 });
}
