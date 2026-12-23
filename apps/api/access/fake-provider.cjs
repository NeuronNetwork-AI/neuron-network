"use strict";

const PLENTY = 1_000_000_000_000n;

function fakeProvider(name) {
  const p = {
    name,
    opened: 0,
    watched: [],
    unwatched: [],
    reads: [],
    confirms: true,
    read: async () => ({ amount: PLENTY, slot: 100 }),
    async open(handlers) {
      p.opened += 1;
      p.handlers = handlers;
      return {
        watch: async (wallet) => (p.watched.push(wallet), p.confirms),
        unwatch: (wallet) => p.unwatched.push(wallet),
        read: (wallet, minSlot) => (p.reads.push([wallet, minSlot]), p.read()),
        close: () => {},
      };
    },
  };
  return p;
}

module.exports = { PLENTY, fakeProvider };
