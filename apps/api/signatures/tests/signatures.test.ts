import assert from "node:assert/strict";
import test from "node:test";
import { ed25519 } from "@noble/curves/ed25519";
import { PublicKey } from "@solana/web3.js";
import { verifySignature, walletBytes } from "../index.ts";

const MESSAGE = "Neuron Network: a message to sign";
const secret = new Uint8Array(32).fill(7);
const otherSecret = new Uint8Array(32).fill(8);
const walletOf = (key: Uint8Array): string => new PublicKey(ed25519.getPublicKey(key)).toBase58();
const wallet = walletOf(secret);
const signed = Buffer.from(ed25519.sign(Buffer.from(MESSAGE), secret));
const signature = signed.toString("base64");

test("a wallet's own signature of the message is accepted", () => {
  assert.equal(verifySignature(MESSAGE, signature, wallet), true);
});

test("another message, wallet or signature is refused", () => {
  const changed = Buffer.from(signed);
  changed[0] = (changed[0] ?? 0) ^ 1;

  assert.equal(verifySignature(`${MESSAGE}.`, signature, wallet), false);
  assert.equal(verifySignature(MESSAGE, signature, walletOf(otherSecret)), false);
  assert.equal(verifySignature(MESSAGE, changed.toString("base64"), wallet), false);
});

test("input that is no signature or no wallet is refused, never thrown", () => {
  const notSignatures = [undefined, null, 5, {}, "", signed.subarray(1).toString("base64"), `${signature}${"A".repeat(20)}`];
  const notWallets = [undefined, null, 5, {}, "", "not a wallet", `${wallet}1`, "1".repeat(45)];

  assert.deepEqual(notSignatures.map((s) => verifySignature(MESSAGE, s, wallet)), notSignatures.map(() => false));
  assert.deepEqual(notWallets.map((w) => verifySignature(MESSAGE, signature, w)), notWallets.map(() => false));
});

test("a signature is taken in one spelling only", () => {
  const respelt = [`${signature} `, ` ${signature}`, `${signature.slice(0, 40)} ${signature.slice(40)}`, signature.replace(/==$/, ""), `${signature.slice(0, -3)}${signature.at(-3) === "A" ? "B" : String.fromCharCode(signature.charCodeAt(signature.length - 3) + 1)}==`];

  assert.deepEqual(respelt.map((s) => Buffer.from(s, "base64").equals(signed)), respelt.map(() => true));
  assert.deepEqual(respelt.map((s) => verifySignature(MESSAGE, s, wallet)), respelt.map(() => false));
});

test("a signature that would fit any message is refused, for the address no key signs for", () => {
  const systemProgram = "1".repeat(32);
  const fitsAnything = Buffer.alloc(64).toString("base64");

  assert.equal(verifySignature(MESSAGE, fitsAnything, systemProgram), false);
});

test("walletBytes gives an address's 32 bytes, or null when it isn't one", () => {
  assert.deepEqual(Buffer.from(walletBytes(wallet) ?? []), Buffer.from(ed25519.getPublicKey(secret)));
  assert.deepEqual([undefined, 5, "", "not a wallet", "1".repeat(45)].map(walletBytes), [null, null, null, null, null]);
});
