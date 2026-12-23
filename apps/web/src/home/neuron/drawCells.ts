import { POINT_BYTES } from "../gl/attributes.ts";
import { IDENTITY } from "../math/mat3.ts";
import type { Mat3 } from "../math/mat3.ts";
import { DUST_POINTS } from "../points/dust.ts";
import type { Placed } from "../points/placer.ts";
import { NEIGHBOURS } from "./neighbours.ts";
import type { NeuronScene } from "./neuronScene.ts";

export type Shot = {
  readonly rotation: Mat3;
  readonly now: number;
  readonly dpr: number;
  readonly shortSide: number;
  readonly assembled: number;
  readonly placed: Placed;
  readonly pulse: number;
  readonly neighbourPulses: readonly number[];
  readonly sparkCount: number;
  readonly isStill: boolean;
};

export const SCALE = 2.0;
export const CENTRE_Y = 0.16;

function setView({ gl, program, bloom }: NeuronScene, shot: Shot): void {
  const aspect = gl.canvas.width / gl.canvas.height;
  gl.uniformMatrix3fv(program.at("uRot"), false, shot.rotation);
  gl.uniform2f(program.at("uView"), aspect > 1 ? aspect : 1, aspect > 1 ? 1 : 1 / aspect);
  gl.uniform2f(program.at("uCenter"), 0, CENTRE_Y);
  gl.uniform1f(program.at("uScale"), SCALE);
  gl.uniform1f(program.at("uDpr"), shot.dpr);
  gl.uniform1f(program.at("uTime"), shot.now / 1000);
  gl.uniform1f(program.at("uMotion"), shot.isStill ? 0 : 1);
  gl.uniform1f(program.at("uHdr"), bloom ? 1 : 0);
  gl.uniform1f(program.at("uAssemble"), shot.assembled);
  gl.uniform1f(program.at("uSpan"), shot.placed.span);
}

function drawNeighbours({ gl, program, cell }: NeuronScene, shot: Shot): void {
  const many = Math.max(1, Math.floor(Math.min(cell.count * 0.4, shot.placed.placed)));
  gl.uniform1f(program.at("uFront"), 1e9);
  gl.uniform1f(program.at("uBoost"), Math.min(5, Math.pow((cell.count * 0.4) / many, 0.6)));
  NEIGHBOURS.forEach((neighbour, index) => {
    gl.uniformMatrix3fv(program.at("uInst"), false, neighbour.rot);
    gl.uniform3f(program.at("uOffset"), ...neighbour.off);
    gl.uniform1f(program.at("uInstScale"), neighbour.s);
    const gain = cell.gain * neighbour.dim * 2.5 * shot.assembled * shot.assembled;
    gl.uniform1f(program.at("uGain"), gain);
    gl.uniform1f(program.at("uAssemble"), 1);
    gl.uniform1f(program.at("uPulse"), shot.neighbourPulses[index] ?? 0);
    gl.drawArrays(gl.POINTS, 0, many);
  });
}

function drawMain({ gl, program, cell }: NeuronScene, shot: Shot): void {
  gl.uniform1f(program.at("uAssemble"), shot.assembled);
  gl.uniform1f(program.at("uFront"), shot.placed.front);
  gl.uniform1f(program.at("uBoost"), shot.placed.boost);
  gl.uniformMatrix3fv(program.at("uInst"), false, IDENTITY);
  gl.uniform3f(program.at("uOffset"), 0, 0, 0);
  gl.uniform1f(program.at("uInstScale"), 1);
  gl.uniform1f(program.at("uGain"), cell.gain);
  gl.uniform1f(program.at("uPulse"), shot.pulse);
  gl.drawArrays(gl.POINTS, 0, shot.placed.n);
}

function drawDustAndSparks(scene: NeuronScene, shot: Shot): void {
  const { gl, program, cell, dust, sparks, sparkData } = scene;
  const cellArray = cell.stored?.array ?? null;
  gl.bindVertexArray(dust.array);
  gl.drawArrays(gl.POINTS, 0, DUST_POINTS);
  gl.bindVertexArray(cellArray);
  if (!shot.sparkCount) return;
  gl.bindVertexArray(sparks.array);
  gl.bindBuffer(gl.ARRAY_BUFFER, sparks.buffer);
  const used = new Uint8Array(sparkData.buffer, 0, shot.sparkCount * POINT_BYTES);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, used);
  gl.uniform1f(program.at("uInstScale"), 3);
  gl.uniform1f(program.at("uPulse"), -9);
  gl.drawArrays(gl.POINTS, 0, shot.sparkCount);
  gl.bindVertexArray(cellArray);
}

export function drawCells(scene: NeuronScene, shot: Shot): void {
  const { gl, program, bloom, cell } = scene;
  const canvas = gl.canvas;
  const targets = bloom ? scene.targets(canvas.width, canvas.height) : null;
  gl.bindFramebuffer(gl.FRAMEBUFFER, targets ? targets.scene.frame : null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.useProgram(program.handle);
  gl.bindVertexArray(cell.stored?.array ?? null);
  setView(scene, shot);
  const base = shot.shortSide / 420;
  for (const halo of bloom ? [0] : [0, 1]) {
    gl.uniform1f(program.at("uHalo"), halo);
    gl.uniform1f(program.at("uSize"), (halo ? 12 : 4.6) * base);
    if (shot.assembled > 0) drawNeighbours(scene, shot);
    drawMain(scene, shot);
    drawDustAndSparks(scene, shot);
  }
  gl.disable(gl.BLEND);
  if (!bloom || !targets) return;
  const look = { exposure: 1.35, bloom: 0.7, widths: [1.0, 1.0, 1.5] } as const;
  bloom(targets, look, (composite) => gl.uniform2f(composite.at("uFade"), 0.1, 0.1));
}
