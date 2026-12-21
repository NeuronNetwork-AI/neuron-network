"use strict";

class BalanceFeed {
  constructor({ providers = [], holders = null } = {}) {
    this.providers = providers;
    this.holders = holders;
  }
  async start() {
    for (const p of this.providers) await p.open({ onSlot() {}, onBalance() {}, onClose() {} });
  }
  watch() {}
  async tick() {}
  status() {
    return { providers: this.providers.map((p) => ({ name: p.name, up: false })) };
  }
}

function wsProvider({ name, ws, WebSocketImpl = globalThis.WebSocket }) {
  return {
    name,
    async open() {
      const socket = new WebSocketImpl(ws);
      socket.onmessage = () => {};
      socket.onclose = () => {};
      return { watch() {}, async read() {}, close() {} };
    },
  };
}

module.exports = { BalanceFeed, wsProvider };
