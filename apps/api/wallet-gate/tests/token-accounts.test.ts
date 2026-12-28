import test from "node:test";
import assert from "node:assert/strict";
import { PublicKey } from "@solana/web3.js";
import { coveredBy } from "../token-accounts.ts";

const WALLET = "11111111111111111111111111111112";
const MINT = "9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump";

test("a balance is covered by the feed only when every token account it adds up is one the feed watches", () => {
  const ata = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
  const mine = PublicKey.findProgramAddressSync([new PublicKey(WALLET).toBuffer(), new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA").toBuffer(), new PublicKey(MINT).toBuffer()], ata)[0].toBase58();
  assert.strictEqual(coveredBy(WALLET, MINT, []), true);
  assert.strictEqual(coveredBy(WALLET, MINT, [mine]), true);
  assert.strictEqual(coveredBy(WALLET, MINT, [mine, WALLET]), false);
});
