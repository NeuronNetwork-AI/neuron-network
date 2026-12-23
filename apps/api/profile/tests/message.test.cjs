"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildMessage, parseMessage } = require("../message.ts");

const WALLET = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const MIA = { name: "Mia", trait: "shy", type: "cat", love: "the moon" };
const FIELDS = { name: "Zed 9", character: MIA, visit: true, wallet: WALLET, chain: CHAIN, time: "2026-12-12T12:00:00.000Z" };
const TEXT = `Neuron Network: my profile

Name: Zed 9
Character: Mia, a shy cat who loves the moon
Send it into the story: yes

Wallet: ${WALLET}
Chain: ${CHAIN}
Time: 2026-12-12T12:00:00.000Z

Signing this costs nothing and moves no funds. Your profile and wallet address are public.`;

test("the message a wallet signs says everything it does, in plain text", () => {
  assert.equal(buildMessage(FIELDS), TEXT);
  assert.deepEqual(parseMessage(TEXT), FIELDS);
});

test("a profile without a display name has no line for one", () => {
  const bare = TEXT.replace("Name: Zed 9\n", "").replace("story: yes", "story: no");
  assert.equal(buildMessage({ ...FIELDS, name: null, visit: false }), bare);
  assert.deepEqual(parseMessage(bare), { ...FIELDS, name: null, visit: false });
});

test("anything that isn't exactly such a message is nothing", () => {
  const changed = [["shy", "evil"], ["yes", "maybe"], ["Mia,", "Mia Rose,"], ["Mia,", "mia,"], ["Name: Zed 9", "Name: <b>"], ["12:00:00.000Z", "12:00"], [WALLET, "0OIl"]].map(([from, to]) => TEXT.replace(from, to));
  for (const wrong of [`${TEXT}\n`, ` ${TEXT}`, ...changed, "", null, 7]) assert.equal(parseMessage(wrong), null, String(wrong));
});
