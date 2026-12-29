import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";
import { allowance } from "../../../http/index.ts";
import { HolderError } from "../../../wallet-gate/index.ts";
import { serveWeb } from "../../index.ts";
import type { WebParts } from "../../index.ts";

const NODE = "http://127.0.0.1:9";

export type Given = { [Part in keyof WebParts]?: object };

export const EVERY_PART_CLOSED = {
  explorer: { explorer: { answer: async () => [], cost: () => 0 }, info: () => ({}), notices: null, log: () => {} },
  models: { nodeUrl: () => NODE, lane: false, list: null },
  picks: { file: null, picks: null },
  operators: { nodeUrl: () => NODE, lane: false, lists: null, startedAt: 0, lastAsked: null, reports: null, lending: null, log: () => {} },
  story: { files: { asks: null, story: null, pages: null }, asks: null, feed: { follow: () => {}, keepOpen: () => {} }, hello: () => ({}) },
  profile: { file: null, site: "https://site.test", profiles: null },
  privateQuestions: { room: null },
  walletGate: { holders: null },
  chat: { chats: null, refusedByGate: (error: unknown) => error instanceof HolderError },
};

export async function serving(t: Pick<TestContext, "after">, given: Given = {}, { origins = [] as string[], health = (): object => ({ status: "ok" }), log = (_line: string): void => {} } = {}): Promise<string> {
  const parts = Object.fromEntries(Object.entries(EVERY_PART_CLOSED).map(([name, part]) => [name, { ...part, ...given[name as keyof WebParts] }]));
  const server = serveWeb({ host: "127.0.0.1", port: 0, origins, health, parts: { allowed: allowance({ now: () => 0 }), ...parts } as unknown as WebParts, log });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  if (!server.listening) await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
