"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Asks } = require("../line.ts");
const { buildMessage } = require("../message.ts");

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const WALLET = "So11111111111111111111111111111111111111112";
const TIME = "2026-12-04T12:00:00.000Z";

function saved(to, name) {
  const message = buildMessage({ to: name, text: "Why is the moon so bright?", wallet: WALLET, chain: CHAIN, time: TIME });
  return { id: to, wallet: WALLET, to, text: "Why is the moon so bright?", time: TIME, message, signature: `signed for ${to}`, tries: 0 };
}

test("a saved question for a friend who has left the cast is let go", () => {
  const asks = new Asks({ cast: [{ id: "lily", name: "Lily" }], chain: CHAIN });

  asks.restore({ pending: [saved("ben", "Ben"), saved("lily", "Lily")], lastByWallet: [] });

  assert.equal(asks.waiting, 1);
  assert.equal(asks.pick(["ben", "lily"]).id, "lily");
});
