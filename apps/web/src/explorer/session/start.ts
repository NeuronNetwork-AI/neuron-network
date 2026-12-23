import type { Board } from "./board.ts";
import { createExplorer } from "./explorer.ts";
import type { Explorer } from "./explorer.ts";
import { syncEndpoint } from "./glossary.ts";
import { go } from "./navigate.ts";
import { scheduleRefresh } from "./refresh.ts";
import { parseRoute } from "./route.ts";
import type { World } from "./world.ts";

export type Running = { readonly explorer: Explorer; readonly stop: () => void };

function listen(explorer: Explorer): () => void {
  const navigated = () => {
    window.scrollTo({ top: 0, behavior: "instant" });
    explorer.state.focusNext = true;
    void go(explorer);
  };
  const shown = () => {
    if (!document.hidden && parseRoute(location.hash)?.name === "home") {
      scheduleRefresh(explorer);
    }
  };
  window.addEventListener("hashchange", navigated);
  document.addEventListener("visibilitychange", shown);
  return () => {
    window.removeEventListener("hashchange", navigated);
    document.removeEventListener("visibilitychange", shown);
  };
}

export function startExplorer(world: World, board: Board): Running {
  const explorer = createExplorer(world, board);
  const unlisten = listen(explorer);
  explorer.height.release();
  syncEndpoint(explorer, false);
  void go(explorer);
  const stop = () => {
    unlisten();
    explorer.generation.advance();
    clearTimeout(explorer.state.timer);
  };
  return { explorer, stop };
}
