import { expect, test, vi } from "vite-plus/test";
import { RestartWatch } from "./RestartWatch.ts";
import { Server } from "./Server.ts";

function askedBy(hostname: string, path: string): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    return new Response("{}");
  });
  void new Server(hostname, new RestartWatch()).read({ path, timeoutMs: 1_000 });
  return asked;
}

test.for([
  ["localhost", "/feed/models", "http://127.0.0.1:4174/feed/models"],
  ["127.0.0.1", "/rpc/info", "http://127.0.0.1:4174/rpc/info"],
  ["localhost", "/checkup/blockhash", "/checkup/blockhash"],
  ["neuronnetwork.dev", "/feed/models", "/feed/models"],
  ["neuronnetwork.dev", "/checkup/blockhash", "/checkup/blockhash"],
] as const)("on %s, a call to %s goes to %s", ([hostname, path, expected]) => {
  expect(askedBy(hostname, path)).toEqual([expected]);
});
