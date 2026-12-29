import type { Bytes } from "../bytes.ts";
import { joinBytes, randomBytes, sameBytes } from "../bytes.ts";
import { digestOf } from "../cipher.ts";
import { PrivateQuestionError } from "../errors.ts";
import { shuffled } from "../shuffled.ts";

const LEVELS = 6;
export const BUNDLE_SIZE = 2 ** LEVELS;

const NODE_PREFIX = Uint8Array.of(1);

export type Place = { readonly index: number; readonly path: readonly Bytes[] };
export type Bundle = { readonly root: Bytes; readonly places: readonly Place[] };

const nodeOver = (left: Bytes, right: Bytes): Promise<Bytes> => digestOf(joinBytes(NODE_PREFIX, left, right));

function nodeAt(level: readonly Bytes[], index: number): Bytes {
  const node = level[index];
  if (node === undefined) throw new RangeError(`This bundle has no place ${index}.`);
  return node;
}

const levelAbove = (level: readonly Bytes[]): Promise<Bytes[]> =>
  Promise.all(Array.from({ length: level.length / 2 }, (_, pair) => nodeOver(nodeAt(level, 2 * pair), nodeAt(level, 2 * pair + 1))));

async function levelsOver(leaves: Bytes[]): Promise<Bytes[][]> {
  const levels = [leaves];
  let top = leaves;
  while (top.length > 1) {
    top = await levelAbove(top);
    levels.push(top);
  }
  return levels;
}

export async function makeBundle(leaves: readonly Bytes[]): Promise<Bundle> {
  if (leaves.length > BUNDLE_SIZE) throw new PrivateQuestionError("bundle-full");
  const dummies = Array.from({ length: BUNDLE_SIZE - leaves.length }, () => randomBytes(32));
  const placed = shuffled([...leaves, ...dummies]);
  const levels = await levelsOver(placed);
  const [root] = levels.pop() ?? [];
  if (root === undefined) throw new RangeError("A bundle always has a root.");
  const placeOf = (index: number): Place => ({ index, path: levels.map((level, height) => nodeAt(level, (index >> height) ^ 1)) });
  return { root, places: leaves.map((leaf) => placeOf(placed.indexOf(leaf))) };
}

export async function isInBundle(leaf: Bytes, { index, path }: Place, root: Bytes): Promise<boolean> {
  const isAPlace = path.length === LEVELS && Number.isInteger(index) && index >= 0 && index < BUNDLE_SIZE;
  if (!isAPlace) return false;
  let node = leaf;
  for (const [height, sibling] of path.entries()) {
    const isRight = ((index >> height) & 1) === 1;
    node = isRight ? await nodeOver(sibling, node) : await nodeOver(node, sibling);
  }
  return sameBytes(node, root);
}
