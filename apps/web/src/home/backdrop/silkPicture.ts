import { FROM_LAPTOP } from "../../page/screens.ts";
import { trackResources } from "../gl/resources.ts";
import type { Gl } from "../gl/resources.ts";
import { canvasSize, heroAmount } from "./pacing.ts";
import { SILK_FRAGMENT } from "./silkFragment.ts";
import { SILK_VERTEX } from "./silkVertex.ts";

type Picture = {
  readonly gl: Gl;
  readonly canvas: HTMLCanvasElement;
  readonly stop: AbortSignal;
};

function coverScreen(gl: Gl, buffer: WebGLBuffer, corner: number): void {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
}

export function createSilk({ gl, canvas, stop }: Picture) {
  const resources = trackResources(gl, stop);
  const program = resources.program(SILK_VERTEX, SILK_FRAGMENT);
  gl.useProgram(program.handle);
  coverScreen(gl, resources.buffer(), program.attribute("aPos"));
  const hero = document.querySelector("[data-hero]");
  const wide = matchMedia(FROM_LAPTOP);

  function resize(quality: number): void {
    const scale = Math.min(window.devicePixelRatio || 1, 2) * quality;
    const { w, h } = canvasSize(canvas.clientWidth, canvas.clientHeight, scale);
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
    gl.viewport(0, 0, w, h);
  }

  return (seconds: number, quality: number): void => {
    resize(quality);
    const rendered = canvas.width / Math.max(1, canvas.clientWidth);
    const amount = hero ? heroAmount(hero.getBoundingClientRect().bottom, window.innerHeight) : 0;
    gl.uniform2f(program.at("uRes"), canvas.width, canvas.height);
    gl.uniform1f(program.at("uTime"), seconds);
    gl.uniform1f(program.at("uWide"), wide.matches ? 1 : 0);
    gl.uniform1f(program.at("uScale"), Math.max(0.25, rendered));
    gl.uniform1f(program.at("uHero"), amount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
