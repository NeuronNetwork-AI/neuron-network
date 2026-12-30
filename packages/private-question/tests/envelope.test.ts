import assert from "node:assert/strict";
import { test } from "node:test";
import { AEAD_AES_128_GCM, CipherSuite, KDF_HKDF_SHA256, KEM_DHKEM_X25519_HKDF_SHA256 } from "hpke";
import { fromHex, textBytes } from "../bytes.ts";
import type { Bytes } from "../bytes.ts";
import { makeMachineKeys } from "../machine.ts";
import { suite } from "../suite.ts";
import { openAnswer, openRequest, sealRequest } from "../ways/envelope.ts";
import { readAnswer, readRequest, writeAnswer, writeRequest } from "../ways/message.ts";
import { readWayIn, writeWayIn } from "../ways/way-in.ts";
import { refusedAs } from "./a-question.ts";

const RFC = {
  suite: new CipherSuite(KEM_DHKEM_X25519_HKDF_SHA256, KDF_HKDF_SHA256, AEAD_AES_128_GCM),
  secretKey: "3c168975674b2fa8e465970b79c8dcf09f1c741626480bd4c6162fc5b6a98e1a",
  publicKey: "31e1f05a740102115220e9af918f738674aec95f54db6e04eb705aae8e798155",
  request: "00034745540568747470730b6578616d706c652e636f6d012f",
  sealed: "010020000100014b28f881333e7c164ffc499ad9796f877f4e1051ee6d31bad19dec96c208b4726374e469135906992e1268c594d2a10c695d858c40a026e7965e7d86b83dd440b2c0185204b4d63525",
  exchange: "4b28f881333e7c164ffc499ad9796f877f4e1051ee6d31bad19dec96c208b472",
  info: "6d6573736167652f626874747020726571756573740001002000010001",
  sealedAnswer: "c789e7151fcba46158ca84b04464910d86f9013e404feea014e7be4a441f234f857fbd",
  answer: "0140c8",
};

async function rfcKeys() {
  const publicKey = await RFC.suite.DeserializePublicKey(fromHex(RFC.publicKey));
  return { publicKey, privateKey: await RFC.suite.DeserializePrivateKey(fromHex(RFC.secretKey), true) };
}

test("the request in RFC 9458's worked example opens to the request it says", async () => {
  const { request } = await openRequest(RFC.suite, { keyId: 1, keys: await rfcKeys() }, fromHex(RFC.sealed));

  assert.deepEqual(request, fromHex(RFC.request));
  assert.deepEqual(readRequest(request), { path: "/", authorization: "", body: "" });
});

test("the answer in the same example opens to the answer it says", async () => {
  const exchange = fromHex(RFC.exchange);
  const context = await RFC.suite.SetupRecipient(await rfcKeys(), exchange, { info: fromHex(RFC.info) });
  const answer = await openAnswer(RFC.suite, { context, exchange }, fromHex(RFC.sealedAnswer));

  assert.deepEqual(answer, fromHex(RFC.answer));
  assert.deepEqual(readAnswer(answer), { status: 200, text: "" });
});

test("an answer comes back to whoever sent the request, and to nobody else", async () => {
  const { keys, publicKey } = await makeMachineKeys();
  const mine = await sealRequest(suite, { keyId: 3, publicKey }, textBytes("mine"));
  const another = await sealRequest(suite, { keyId: 3, publicKey }, textBytes("another"));
  const { request, sealAnswer } = await openRequest(suite, { keyId: 3, keys }, mine.sealed);
  const answer = await sealAnswer(textBytes("the answer"));

  assert.deepEqual(request, textBytes("mine"));
  assert.deepEqual(await mine.openAnswer(answer), textBytes("the answer"));
  await assert.rejects(another.openAnswer(answer), refusedAs("damaged"));
  await assert.rejects(mine.openAnswer(answer.with(-1, (answer.at(-1) ?? 0) ^ 1) as Bytes), refusedAs("damaged"));
  assert.notDeepEqual(await sealAnswer(textBytes("the answer")), answer);
});

test("a request that was changed anywhere, or cut short, doesn't open", async () => {
  const { keys, publicKey } = await makeMachineKeys();
  const { sealed } = await sealRequest(suite, { keyId: 3, publicKey }, textBytes("mine"));

  for (const at of [7, 1_130, sealed.length - 1]) {
    const changed = sealed.slice();
    changed[at] = (changed[at] ?? 0) ^ 1;
    await assert.rejects(openRequest(suite, { keyId: 3, keys }, changed), refusedAs("damaged"), `byte ${at}`);
  }
  await assert.rejects(openRequest(suite, { keyId: 3, keys }, sealed.slice(0, 900)), refusedAs("damaged"));
  await assert.rejects(openRequest(suite, { keyId: 4, keys }, sealed), refusedAs("damaged"));
});

test("messages of every length come back as they were, in sizes that say little", () => {
  for (const [length, size] of [[0, 1_024], [63, 1_024], [64, 1_024], [900, 1_024], [1_100, 2_048], [16_383, 32_768], [16_384, 32_768], [70_000, 131_072]] as const) {
    const request = { path: "/feed/private/ask", authorization: 'PrivateToken token="x"', body: "é".repeat(length / 2) };
    const answer = { status: 429, text: "a".repeat(length) };

    assert.deepEqual(readRequest(writeRequest(request)), request);
    assert.deepEqual(readAnswer(writeAnswer(answer)), answer);
    assert.equal(writeAnswer(answer).length, size, `${length}`);
  }
});

test("a message of the other kind, or with a length past its end, is refused", () => {
  const request = { path: "/a", authorization: "", body: "" };

  assert.throws(() => readRequest(writeAnswer({ status: 200, text: "" })), refusedAs("damaged"));
  assert.throws(() => readAnswer(writeRequest(request)), refusedAs("damaged"));
  for (const wrong of ["", "0005", "00c0ffffffffffffff"]) assert.throws(() => readRequest(fromHex(wrong)), refusedAs("damaged"), wrong);
});

test("the key a site shows is written as RFC 9458 has it, and one of another kind is refused", async () => {
  const { publicKey } = await makeMachineKeys();
  const written = writeWayIn({ keyId: 9, publicKey });

  assert.equal(Buffer.from(written.slice(0, 3)).toString("hex"), "09647a");
  assert.equal(Buffer.from(written.slice(-6)).toString("hex"), "000400010002");
  assert.deepEqual(readWayIn(written), { keyId: 9, publicKey });
  for (const wrong of [written.slice(0, -1), fromHex(`010020${RFC.publicKey}00080001000100010003`)]) assert.throws(() => readWayIn(wrong), refusedAs("unknown-suite"));
});
