import assert from "node:assert/strict";
import type { BalanceProvider, Handlers, TakenBalance } from "../balance-feed.ts";

export const PLENTY = 1_000_000_000_000n;

export type FakeProvider = BalanceProvider & {
  opened: number;
  watched: string[];
  unwatched: string[];
  reads: [string, number | null][];
  confirms: unknown;
  handlers: Handlers | null;
  read: () => Promise<TakenBalance>;
};

export function handlersOf({ handlers }: { handlers: Handlers | null }): Handlers {
  assert.ok(handlers, "the provider hasn't been opened");
  return handlers;
}

export function fakeProvider(name: string): FakeProvider {
  const p: FakeProvider = {
    name,
    opened: 0,
    watched: [],
    unwatched: [],
    reads: [],
    confirms: true,
    handlers: null,
    read: async () => ({ amount: PLENTY, slot: 100 }),
    async open(handlers) {
      p.opened += 1;
      p.handlers = handlers;
      return {
        watch: async (wallet) => {
          p.watched.push(wallet);
          return p.confirms;
        },
        unwatch: (wallet) => {
          p.unwatched.push(wallet);
        },
        read: (wallet, minSlot) => {
          p.reads.push([wallet, minSlot]);
          return p.read();
        },
        close: () => {},
      };
    },
  };
  return p;
}
