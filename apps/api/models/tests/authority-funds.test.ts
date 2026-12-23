import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, LAMPORTS_PER_SOL, SystemInstruction } from "@solana/web3.js";
import { fundAuthority } from "../index.ts";

const LOW = 0.1 * LAMPORTS_PER_SOL;
const KEY = Keypair.generate().publicKey;

type Story = Parameters<typeof fundAuthority>[0];
type Moved = { builders: Parameters<Story["sendAll"]>[0]; what: string; options: { resendMs: number } };

function payerSeeing(balance: number): Story & { looked: unknown[][]; moved: Moved[] } {
  const payer = Keypair.generate();
  const looked: unknown[][] = [];
  const moved: Moved[] = [];
  return {
    payer,
    looked,
    moved,
    connection: {
      getBalance: async (key, commitment) => {
        looked.push([key.toBase58(), commitment]);
        return balance;
      },
    },
    sendAll: async (builders, what, options) => moved.push({ builders, what, options }),
  };
}

test("a key that runs low is given 1 SOL by the story's payer", async () => {
  const story = payerSeeing(LOW - 1);
  assert.equal(await fundAuthority(story, KEY), LAMPORTS_PER_SOL);
  assert.deepEqual(story.looked, [[KEY.toBase58(), "processed"]]);
  const [move] = story.moved;
  assert.ok(move);
  const { builders, what, options } = move;
  assert.deepEqual([story.moved.length, builders.length, what, options], [1, 1, "fund the key that adds models", { resendMs: 30_000 }]);
  const [[instruction]] = builders[0]?.() ?? [[]];
  assert.ok(instruction);
  const { fromPubkey, toPubkey, lamports } = SystemInstruction.decodeTransfer(instruction);
  assert.deepEqual([fromPubkey.toBase58(), toPubkey.toBase58(), Number(lamports)], [story.payer.publicKey.toBase58(), KEY.toBase58(), LAMPORTS_PER_SOL]);
});

test("a key with 0.1 SOL has enough", async () => {
  const story = payerSeeing(LOW);
  assert.deepEqual([await fundAuthority(story, KEY), story.moved], [0, []]);
});

test("where no key adds models, or the payer does it itself, nothing is moved or asked", async () => {
  const story = payerSeeing(0);
  assert.deepEqual([await fundAuthority(story, null), await fundAuthority(story, story.payer.publicKey)], [0, 0]);
  assert.deepEqual([story.moved, story.looked], [[], []]);
});
