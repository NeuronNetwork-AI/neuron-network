import test from "node:test";
import assert from "node:assert/strict";
import { modelWidth, wordsSoFar } from "../account-bytes.ts";

function modelHead(parts: number, width: number): Buffer {
  const head = Buffer.alloc(96 + 32 * 63 + 64);
  head.writeUInt32LE(parts, 12);
  head.writeUInt32LE(width, 96 + 32 * (Math.max(1, parts) - 1) + 4);
  return head;
}

for (const parts of [0, 1, 2, 64]) {
  test(`the width of a model whose head names ${parts} parts is found after their addresses`, () => {
    assert.equal(modelWidth(modelHead(parts, 960)), 960);
  });
}

for (const [width, offset] of [[960, 32 + 96 + 3840], [961, 32 + 96 + 3848], [962, 32 + 96 + 3848]] as const) {
  test(`the words so far start on an eighth byte after a state ${width} wide`, () => {
    const session = Buffer.alloc(128);
    session.writeUInt32LE(40, 32 + 16);

    assert.deepEqual(wordsSoFar(session, width), { offset, length: 80 });
  });
}
