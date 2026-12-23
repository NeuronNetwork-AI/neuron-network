import test from "node:test";
import assert from "node:assert/strict";
import { LaneError, explain } from "../errors.ts";
import type { LaneErrorCode } from "../errors.ts";

const WHERE = { rpc: "http://chain.example:8899", wallet: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU" };
const explained = (message: string, cause?: Error) => explain(new Error(message, cause ? { cause } : undefined), WHERE);

const CODES: [what: string, message: string, code: LaneErrorCode][] = [
  ["a wallet with too little SOL for the fee", "Transaction simulation failed: insufficient funds for fee", "not-enough-funds"],
  ["a wallet short of lamports", "Transfer: insufficient lamports 5, need 10", "not-enough-funds"],
  ["a wallet that never held anything", "Attempt to debit an account but found no record of a prior credit.", "not-enough-funds"],
  ["an instruction that failed for funds", 'open: abc failed: {"InstructionError":[0,"InsufficientFunds"]}', "not-enough-funds"],
  ["a conversation with no room left", "lane: the conversation is full (60 of 64 words)", "question-too-long"],
  ["a chain that doesn't take a level yet", "Program log: this chain doesn't take a level yet", "level-not-yet"],
  ["an answer that didn't come in time", "lane: the answer timed out", "answer-timeout"],
  ["a request that expired", "lane: the request ended without an answer (it expired or was cancelled)", "no-answer"],
  ["a refused connection", "connect ECONNREFUSED 127.0.0.1:8899", "chain-unreachable"],
  ["a name that doesn't resolve", "getaddrinfo ENOTFOUND chain.example", "chain-unreachable"],
  ["a connection cut mid-reply", "socket hang up", "chain-unreachable"],
  ["anything else the chain says no to", "invalid account data for instruction", "refused"],
];
for (const [what, message, code] of CODES) {
  test(`${what} is reported as ${code}`, () => {
    const e = explained(message);

    assert.ok(e instanceof LaneError);
    assert.equal(e.code, code);
  });
}

test("an error that is already a LaneError is passed through as it is", () => {
  const original = new LaneError("no-such-model", "not one of this chain's models: fetch failed");

  const e = explain(original, WHERE);

  assert.equal(e, original);
});

test("the reason inside an error's cause decides the code", () => {
  const e = explained("request failed", new Error("connect ECONNREFUSED 127.0.0.1:8899"));

  assert.equal(e.code, "chain-unreachable");
});

test("the original error is kept as the cause", () => {
  const original = new Error("fetch failed");

  const e = explain(original, WHERE);

  assert.equal(e.cause, original);
});

test("a wallet with too little SOL is told so even when the network is mentioned too", () => {
  const e = explained("network refused it: insufficient funds for fee");

  assert.equal(e.code, "not-enough-funds");
});

test("an answer that timed out is not called an unreachable chain when the connection dropped too", () => {
  const e = explained("lane: the answer timed out", new Error("fetch failed"));

  assert.equal(e.code, "answer-timeout");
});

test("the funds message names the wallet to add SOL to", () => {
  const e = explained("insufficient funds for fee");

  assert.match(e.message, /7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU/);
});

test("the unreachable message names the address that didn't answer", () => {
  const e = explained("fetch failed");

  assert.match(e.message, /http:\/\/chain\.example:8899/);
});

test("a refusal carries the chain's reason without the lane prefix", () => {
  const e = explained("lane: nothing asked");

  assert.equal(e.message, "The chain refused this: nothing asked");
});

test("something thrown that isn't an Error is still reported with its text", () => {
  const e = explain("account in use", WHERE);

  assert.deepEqual([e.code, e.message], ["refused", "The chain refused this: account in use"]);
});
