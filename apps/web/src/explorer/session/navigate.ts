import { DEVNET } from "../network/endpoint.ts";
import { Stale, unanswered, Unreachable } from "../rpc/errors.ts";
import type { StillWanted } from "../rpc/generation.ts";
import { failureWords } from "../words/failureWords.ts";
import { connected, focusHeading, setConnection } from "./connection.ts";
import type { Explorer } from "./explorer.ts";
import { syncEndpoint, syncGlossary } from "./glossary.ts";
import { isGlossaryOpen } from "./glossaryOpen.ts";
import { loadLive } from "./loadLive.ts";
import { publish } from "./publish.ts";
import { scheduleRefresh } from "./refresh.ts";
import { isStale } from "./stale.ts";
import { parseRoute } from "./route.ts";
import type { Route } from "./route.ts";
import { viewDetail } from "./viewDetail.ts";
import { viewHome } from "./viewHome.ts";
import { showWaiting, titleOf } from "./waiting.ts";
import { viewLive } from "./watchLive.ts";

function needsWaiting({ board }: Explorer, route: Route): boolean {
  const { kind } = board.state().screen;
  return route.name !== "home" || kind === "empty" || kind === "failure" || kind === "refused";
}

async function fallBack(explorer: Explorer, route: Route, check: StillWanted): Promise<void> {
  check();
  if (explorer.state.picked) throw new Unreachable();
  explorer.state.fellBack = true;
  explorer.state.endpoint = DEVNET;
  syncEndpoint(explorer, isGlossaryOpen());
  showWaiting(explorer, route);
}

async function reachLive(explorer: Explorer, route: Route, check: StillWanted): Promise<void> {
  try {
    await loadLive(explorer);
    syncGlossary(explorer, isGlossaryOpen());
    if (route.name !== "home") await explorer.state.naming;
  } catch {
    await fallBack(explorer, route, check);
  }
}

async function draw(explorer: Explorer, route: Route, check: StillWanted): Promise<boolean> {
  const { state, live } = explorer;
  if (state.endpoint === live) await reachLive(explorer, route, check);
  if (state.endpoint !== live || route.name !== "home") await explorer.programsLoaded;
  check();
  if (route.name !== "home") return viewDetail(explorer, route, check);
  return state.endpoint === live ? viewLive(explorer, check) : viewHome(explorer, check);
}

function showFailure(explorer: Explorer, route: Route, error: unknown): void {
  const { state, live, world, height } = explorer;
  if (unanswered(error)) setConnection(explorer, "bad");
  else connected(explorer);
  const place = { endpoint: state.endpoint, liveEndpoint: live, origin: world.place.origin };
  const words = failureWords(error, place);
  const title = titleOf(explorer, route);
  publish(explorer, { kind: "failure", title, isHome: route.name === "home", words });
  height.release();
  state.focusNext = false;
}

function startOver(explorer: Explorer, route: Route): StillWanted {
  const { state, height, generation } = explorer;
  const check = generation.advance();
  clearTimeout(state.timer);
  state.sections = 0;
  if (needsWaiting(explorer, route)) {
    height.hold();
    showWaiting(explorer, route);
  }
  if (!state.lastOk) setConnection(explorer, "wait");
  return check;
}

export async function go(explorer: Explorer): Promise<void> {
  const route = parseRoute(location.hash);
  if (!route) return;
  const check = startOver(explorer, route);
  try {
    const isWhole = await draw(explorer, route, check);
    if (isStale(check)) return;
    explorer.height.release();
    if (route.name === "home") scheduleRefresh(explorer);
    if (isWhole) connected(explorer);
    focusHeading(explorer);
  } catch (error) {
    if (error instanceof Stale || isStale(check)) return;
    showFailure(explorer, route, error);
  }
}
