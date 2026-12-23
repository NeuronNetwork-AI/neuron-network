import type { RestartWatch } from "../../server/RestartWatch.ts";
import { LOCAL_HOSTS, TERMINAL_PATHS } from "../../server/Server.ts";

export type Fetch = (url: string, request?: RequestInit) => Promise<Response>;

export function isTerminalCall(url: string, page: string): boolean {
  if (!URL.canParse(url, page)) return false;
  const called = new URL(url, page);
  const isOurs = LOCAL_HOSTS.includes(called.hostname) || called.origin === new URL(page).origin;
  return isOurs && TERMINAL_PATHS.test(called.pathname);
}

export function watchedFetch(restarts: RestartWatch, page: () => string): Fetch {
  return (url, request) => {
    const answer = fetch(url, request);
    if (!isTerminalCall(url, page())) return answer;
    return restarts.follow(answer, "slow-means-restarting");
  };
}
