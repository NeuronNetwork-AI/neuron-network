"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { wsProvider } = require("./watch.cjs");

function socketThat(behave) {
  return class {
    constructor() {
      socketThat.last = this;
      setImmediate(() => behave(this));
    }
    send() {}
    close() {
      this.closed = true;
    }
  };
}
const provider = (WebSocketImpl, openMs) => wsProvider({ name: "x", rpc: "http://rpc.invalid", ws: "ws://ws.invalid", mint: "9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump", WebSocketImpl, openMs, answerMs: 20 });

test("a websocket that never opens is given up on and closed", async () => {
  const opening = provider(socketThat(() => {}), 10).open({});

  await assert.rejects(opening, /no answer/);

  assert.equal(socketThat.last.closed, true);
});

test("a websocket that fails to connect is reported", async () => {
  const opening = provider(socketThat((s) => s.onerror())).open({});

  await assert.rejects(opening, /couldn't connect/);
});

test("a message that isn't JSON is passed over and the next one is still read", async () => {
  const slots = [];
  await provider(socketThat((s) => s.onopen())).open({ onSlot: (slot) => slots.push(slot) });

  socketThat.last.onmessage({ data: "<html>busy</html>" });
  socketThat.last.onmessage({ data: JSON.stringify({ method: "slotNotification", params: { result: { slot: 9 } } }) });

  assert.deepEqual(slots, [9]);
});
