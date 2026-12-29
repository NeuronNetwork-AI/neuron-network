import type { Program } from "./gl/program.ts";
import type { Gl } from "./gl/resources.ts";
import type { Vec3 } from "./math/vec3.ts";
import { HELD } from "./morph.ts";
import type { FrameSize, Lens } from "./scene.ts";
import type { StoredShape } from "./shapeStore.ts";

export type Standing = {
  readonly shape: StoredShape;
  readonly lens: Lens;
  readonly turn: Vec3;
};

export type Moment = {
  readonly from: Standing | typeof HELD;
  readonly to: Standing;
  readonly mix: number;
  readonly seconds: number;
  readonly pulse: number;
  readonly frame: FrameSize;
  readonly pixelRatio: number;
};

const FAR = 5;

function setTextures(gl: Gl, program: Program, side: "A" | "B", shape: StoredShape): void {
  const first = side === "A" ? 0 : 3;
  [shape.place, shape.face, shape.ink].forEach((texture, i) => {
    gl.activeTexture(gl.TEXTURE0 + first + i);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(program.at(`${["uPlace", "uFace", "uInk"][i]}${side}`), first + i);
  });
}

function setStanding(gl: Gl, program: Program, side: "A" | "B", standing: Standing): void {
  const { shape, lens, turn } = standing;
  setTextures(gl, program, side, shape);
  gl.uniform4f(program.at(`uLens${side}`), lens.x, lens.y, lens.scale, FAR);
  gl.uniform3f(program.at(`uTurn${side}`), ...turn);
}

export function setMoment(gl: Gl, program: Program, moment: Moment, held: StoredShape): void {
  const { from, to, mix, seconds, pulse, frame } = moment;
  if (from !== HELD) setStanding(gl, program, "A", from);
  else setTextures(gl, program, "A", held);
  setStanding(gl, program, "B", to);
  gl.uniform1i(program.at("uIsHeld"), from === HELD ? 1 : 0);
  gl.uniform2f(program.at("uFrame"), frame.width, frame.height);
  const numbers = { uMix: mix, uTime: seconds, uPulse: pulse };
  Object.entries(numbers).forEach(([name, value]) => gl.uniform1f(program.at(name), value));
}
