import test from "node:test";
import assert from "node:assert";
import { createHash } from "node:crypto";
import { found } from "../../../tests/shared/found.ts";
import type { Bytes } from "../bytes.ts";
import { randomBytes } from "../bytes.ts";
import { BUNDLE_SIZE, isInBundle, makeBundle } from "../receipt/index.ts";
import type { Place } from "../receipt/index.ts";

const leaves = (count: number): Bytes[] => Array.from({ length: count }, () => randomBytes(32));
const chainNode = (left: Uint8Array, right: Uint8Array) => createHash("sha256").update(Uint8Array.of(1)).update(left).update(right).digest();

function climb(leaf: Uint8Array, { index, path }: Place): string {
  const root = path.reduce((node, sibling, height) => (Math.floor(index / 2 ** height) % 2 ? chainNode(sibling, node) : chainNode(node, sibling)), leaf);
  return Buffer.from(root).toString("hex");
}

for (const count of [0, 1, 63, 64]) {
  test(`a bundle of ${count} receipts looks like any other, and each climbs to its root the way the chain's own trees do`, async () => {
    const receipts = leaves(count);

    const { root, places } = await makeBundle(receipts);

    assert.equal(root.length, 32);
    assert.equal(places.length, count);
    assert.deepEqual(places.map(({ path }) => path.length), receipts.map(() => 6));
    assert.deepEqual(receipts.map((leaf, at) => climb(leaf, found(places[at]))), receipts.map(() => Buffer.from(root).toString("hex")));
  });
}

test("a full bundle takes no more", async () => {
  await assert.rejects(makeBundle(leaves(65)), { refusal: "bundle-full" });
});

test("two empty bundles have different roots, so an empty one can't be told", async () => {
  const [one, other] = [await makeBundle([]), await makeBundle([])];

  assert.notDeepEqual(one.root, other.root);
});

test("a receipt's place says nothing about how many others there are", async () => {
  const bundles = await Promise.all(Array.from({ length: 400 }, () => makeBundle(leaves(1))));

  const seen = new Set(bundles.map(({ places }) => found(places[0]).index));

  assert.ok(seen.size > BUNDLE_SIZE / 2, `${seen.size} places seen`);
  assert.ok(Math.max(...seen) >= 48, "a lone receipt also lands near the end");
});

test("a place is refused with another leaf, another place, a short path or a made-up one", async () => {
  const [leaf, other] = [randomBytes(32), randomBytes(32)];
  const { root, places } = await makeBundle([leaf, other]);
  const place = found(places[0]);
  const wrong: [Bytes, Place][] = [
    [other, place],
    [leaf, { ...place, index: place.index ^ 1 }],
    [leaf, { ...place, index: place.index + 64 }],
    [leaf, { ...place, path: place.path.slice(1) }],
    [leaf, { ...place, path: [...place.path.slice(1), randomBytes(32)] }],
    [root, { index: 0, path: [] }],
  ];

  assert.equal(await isInBundle(leaf, place, root), true);
  assert.deepEqual(await Promise.all(wrong.map(([one, at]) => isInBundle(one, at, root))), wrong.map(() => false));
});
