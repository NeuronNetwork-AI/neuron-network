import { POINT_BYTES } from "../gl/attributes.ts";
import { scale } from "../math/vec3.ts";
import type { Vec3 } from "../math/vec3.ts";
import { partOf, positionOf } from "./record.ts";

const DENDRITE = 1;
const BOUTON = 6;

export type Anchors = {
  readonly in: Vec3;
  readonly math: Vec3;
  readonly out: Vec3;
};

type Found = {
  tip: Vec3 | null;
  tipScore: number;
  boutonSum: [number, number, number];
  boutons: number;
};

function lookAtPoint(found: Found, view: DataView, index: number): void {
  const part = partOf(view, index);
  const signal = view.getInt8(index * POINT_BYTES + 9) / 127;
  const at = scale(positionOf(view, index), 1 / 32767);
  if (part === DENDRITE && signal < -0.8 && at[1] - 0.45 * at[0] > found.tipScore) {
    found.tipScore = at[1] - 0.45 * at[0];
    found.tip = at;
  }
  if (part !== BOUTON) return;
  const [x, y, z] = found.boutonSum;
  found.boutonSum = [x + at[0], y + at[1], z + at[2]];
  found.boutons++;
}

export function anchorsOf(bytes: Uint8Array, got: number): Anchors {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const found: Found = { tip: null, tipScore: -9, boutonSum: [0, 0, 0], boutons: 0 };
  for (let i = 0; i < got; i++) lookAtPoint(found, view, i);
  const { tip, boutonSum, boutons } = found;
  return {
    in: tip ?? [-0.6, 0.6, 0],
    math: [0, 0, 0],
    out: boutons ? scale(boutonSum, 1 / boutons) : [0.6, -0.6, 0],
  };
}
