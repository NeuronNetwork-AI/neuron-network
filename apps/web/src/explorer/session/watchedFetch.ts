import type { RestartWatch } from "../../server/RestartWatch.ts";
import { readUrl } from "../../server/readUrl.ts";
import { LOCAL_HOSTS, TERMINAL_PATHS } from "../../server/Server.ts";

export type Fetch = (url: string, request?: RequestInit) => Promise<Response>;

export function isTerminalCall(url: string, page: string): boolean {
  const called = readUrl(url, page);
  if (!called) return false;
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
