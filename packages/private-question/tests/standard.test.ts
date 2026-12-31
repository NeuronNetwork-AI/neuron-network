import test from "node:test";
import assert from "node:assert";
import { AEAD_ChaCha20Poly1305, KEM_MLKEM768_X25519 } from "@panva/hpke-noble";
import { CipherSuite, KDF_HKDF_SHA256 } from "hpke";
import { suite } from "../suite.ts";
import example from "./standard-example.json" with { type: "json" };

const fromHex = (hex: string) => new Uint8Array(Buffer.from(hex, "hex"));
const toHex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

const examplesSuite = new CipherSuite(KEM_MLKEM768_X25519, KDF_HKDF_SHA256, AEAD_ChaCha20Poly1305);

test("the lock names the draft standard's number for the key exchange", () => {
  assert.equal(suite.KEM.id, 0x647a);
});

test("the draft standard's worked example opens, and exports the same key", async () => {
  const privateKey = await examplesSuite.DeserializePrivateKey(fromHex(example.privateKey));

  const opened = await examplesSuite.SetupRecipient(privateKey, fromHex(example.exchange), { info: fromHex(example.info) });

  assert.equal(toHex(await opened.Open(fromHex(example.sealed), fromHex(example.aad))), example.plain);
  assert.equal(toHex(await opened.Export(fromHex(example.exportContext), 32)), example.exported);
});
