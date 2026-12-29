import type { Patience, RestartWatch } from "./RestartWatch.ts";

const LOCAL_SERVER = "http://127.0.0.1:4174";
export const LOCAL_HOSTS = ["localhost", "127.0.0.1"];
export const TERMINAL_PATHS = /^\/(feed|rpc|sync)(\/|$)/;

export type ServerCall = {
  readonly path: string;
  readonly timeoutMs: number;
};

function deadline(timeoutMs: number): AbortSignal | null {
  return "timeout" in AbortSignal ? AbortSignal.timeout(timeoutMs) : null;
}

export class Server {
  readonly isLocal: boolean;
  readonly address: string;
  readonly #restarts: RestartWatch;

  constructor(hostname: string, restarts: RestartWatch) {
    this.isLocal = LOCAL_HOSTS.includes(hostname);
    this.address = this.isLocal ? LOCAL_SERVER : "";
    this.#restarts = restarts;
  }

  read({ path, timeoutMs }: ServerCall): Promise<Response> {
    const request = { cache: "no-store", signal: deadline(timeoutMs) } as const;
    return this.#call(path, request, "slow-means-restarting");
  }

  send({ path, timeoutMs }: ServerCall, body: object): Promise<Response> {
    const request = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: deadline(timeoutMs),
    };
    return this.#call(path, request, "may-take-long");
  }

  listen(path: string): EventSource | null {
    if (typeof EventSource === "undefined") return null;
    return new EventSource(`${this.address}${path}`);
  }

  #call(path: string, request: RequestInit, patience: Patience): Promise<Response> {
    if (!TERMINAL_PATHS.test(path)) return fetch(path, request);
    return this.#restarts.follow(fetch(`${this.address}${path}`, request), patience);
  }
}
