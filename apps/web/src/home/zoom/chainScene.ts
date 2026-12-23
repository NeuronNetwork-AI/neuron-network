import { look, mul } from "../math/mat4.ts";
import { clamp } from "../math/scalar.ts";
import { add, lerp3, norm, scale } from "../math/vec3.ts";
import { fillDist, orbitDir, projection } from "./camera.ts";
import { BLOCK_SIZE, CHAIN_BLOCKS, cellPos, PINK, TARGET, VIOLET } from "./layout.ts";
import type { Box, ChainScene, SceneMoment } from "./scene.ts";

type Wave = {
  readonly wave: number;
  readonly u: number;
  readonly t: number;
  readonly calm: number;
};

function chainBlock(i: number, { wave, u, t, calm }: Wave): Box | null {
  const isOn = i < CHAIN_BLOCKS || u > 0.05;
  const age = wave - i;
  const fresh = isOn && age >= 0 && age < 3 ? 1 - age / 3 : 0;
  const isTarget = i === TARGET;
  const iso = isTarget ? 1 : 1 - clamp((u - 0.45) / 0.4);
  const marked = fresh * 1.1 + (isTarget ? 0.6 + 0.3 * Math.sin(t * 3) : 0);
  const g = (!isOn ? 0.06 : 0.16 + marked * (1 - calm)) * iso;
  if (iso <= 0.001) return null;
  const col = isTarget && calm < 0.5 ? PINK : VIOLET;
  const clear = isTarget ? 1 - 0.85 * clamp((u - 0.7) / 0.3) : 1;
  return { c: cellPos(i), s: BLOCK_SIZE, col: scale(col, g), scale: [1, 1, 1], a: clear };
}

function chainCamera(u: number, { now, aspect, framing, orbit }: SceneMoment) {
  const near =
    fillDist(framing, (BLOCK_SIZE / 2) * 1.02, (BLOCK_SIZE / 2) * 1.02, aspect) + BLOCK_SIZE / 2;
  const far = 15;
  const dir = norm(lerp3(orbitDir(orbit, now / 1000, u), [0, 0, 1], u));
  const dist = far * Math.pow(near / far, u);
  const target = lerp3([0, 0, 0], cellPos(TARGET), u);
  const eye = add(target, scale(dir, dist));
  const lens = { aspect, near: Math.max(0.01, dist * 0.05), far: dist + 30 };
  const vp = mul(projection(framing, lens), look(eye, target, [0, 1, 0]));
  return { vp, eye, dist };
}

export function chainScene(u: number, moment: SceneMoment): ChainScene {
  const t = moment.now / 1000;
  const wave = Math.floor((t * 6) % 160);
  const passing = { wave, u, t, calm: moment.calm };
  const boxes = Array.from({ length: CHAIN_BLOCKS }, (_, i) => chainBlock(i, passing));
  return {
    kind: "chain",
    ...chainCamera(u, moment),
    boxes: boxes.filter((box) => box !== null),
    wave,
    u,
    iso: 1 - clamp((u - 0.45) / 0.4),
    confirmed: Math.min(CHAIN_BLOCKS, wave + 1),
  };
}
