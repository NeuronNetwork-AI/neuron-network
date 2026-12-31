import { rememberChoice } from "../network/choice.ts";
import { DEVNET } from "../network/endpoint.ts";
import { searchTarget } from "../network/search.ts";
import { forgetOtherNetwork } from "../reading.ts";
import type { Explorer } from "./explorer.ts";
import { fillGlossaryFacts, syncEndpoint } from "./glossary.ts";
import { isGlossaryOpen } from "./glossaryOpen.ts";
import { go } from "./navigate.ts";
import { publish } from "./publish.ts";
import { parseRoute } from "./route.ts";
import { showWaiting } from "./waiting.ts";

export type Actions = {
  readonly choose: (network: "live" | "devnet" | "other") => void;
  readonly connectTo: (url: string, token: string) => void;
  readonly search: (typed: string) => void;
  readonly retry: () => void;
  readonly glossaryToggled: (isOpen: boolean) => void;
};

function connectTo(explorer: Explorer, url: string, token: string): void {
  const { state, generation, caches, height, world, board } = explorer;
  Object.assign(state, { endpoint: url, picked: true, token, lastOk: 0 });
  generation.advance();
  forgetOtherNetwork(caches);
  height.hold();
  showWaiting(explorer, { name: "home" });
  rememberChoice(url, token, world.stores);
  syncEndpoint(explorer, isGlossaryOpen());
  board.change({ panelOpen: false });
  if (parseRoute(location.hash)?.name !== "home") location.hash = "#/";
  else void go(explorer);
}

function choose(explorer: Explorer, network: "live" | "devnet" | "other"): void {
  const { state, board, live } = explorer;
  if (network === "other") return board.change({ panelOpen: !board.state().panelOpen });
  board.change({ panelOpen: false });
  const url = network === "live" ? live : DEVNET;
  if (url === state.endpoint && !state.fellBack) return;
  state.fellBack = false;
  connectTo(explorer, url, "");
}

function search(explorer: Explorer, typed: string): void {
  const target = searchTarget(typed);
  if (target.kind === "nothing") return;
  if (target.kind === "unknown") return publish(explorer, { kind: "refused" });
  location.hash = `#/${target.kind}/${target.query}`;
}

export function actionsOf(explorer: () => Explorer | null): Actions {
  const run = (act: (running: Explorer) => void) => {
    const running = explorer();
    if (running) act(running);
  };
  return {
    choose: (network) => run((running) => choose(running, network)),
    connectTo: (url, token) => run((running) => connectTo(running, url, token)),
    search: (typed) => run((running) => search(running, typed)),
    retry: () => run((running) => void go(running)),
    glossaryToggled: (isOpen) => run((running) => void fillGlossaryFacts(running, isOpen)),
  };
}
