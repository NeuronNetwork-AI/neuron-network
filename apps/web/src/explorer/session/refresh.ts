import { refreshEveryMs } from "../network/endpoint.ts";
import { Stale } from "../rpc/errors.ts";
import type { StillWanted } from "../rpc/generation.ts";
import { connected, setConnection } from "./connection.ts";
import type { Explorer } from "./explorer.ts";
import { loadLive } from "./loadLive.ts";
import { isStale } from "./stale.ts";
import { viewHome } from "./viewHome.ts";
import { viewLive } from "./watchLive.ts";
import { parseRoute } from "./route.ts";

const isOnHome = () => parseRoute(location.hash)?.name === "home";

async function readAgain(explorer: Explorer, check: StillWanted): Promise<void> {
  if (explorer.state.endpoint !== explorer.live) {
    await viewHome(explorer, check);
  } else {
    await loadLive(explorer);
    await viewLive(explorer, check);
  }
  scheduleRefresh(explorer);
}

function refresh(explorer: Explorer): void {
  if (!isOnHome()) return;
  if (document.hidden) return scheduleRefresh(explorer);
  const check = explorer.generation.current();
  readAgain(explorer, check).then(
    () => {
      if (!isStale(check)) connected(explorer);
    },
    (error: unknown) => {
      if (error instanceof Stale || isStale(check)) return;
      setConnection(explorer, "bad");
      scheduleRefresh(explorer);
    },
  );
}

export function scheduleRefresh(explorer: Explorer): void {
  const { state, live } = explorer;
  clearTimeout(state.timer);
  if (!isOnHome()) return;
  const every = refreshEveryMs(state.endpoint, live);
  state.timer = setTimeout(() => refresh(explorer), every);
}
