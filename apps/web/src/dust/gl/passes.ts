import { BLUR_FRAGMENT } from "./blurFragment.ts";
import type { Program } from "./program.ts";
import type { Gl, Resources } from "./resources.ts";
import { SCREEN_VERTEX } from "./screenVertex.ts";
import type { BloomTargets, Target } from "./targets.ts";

export type ScreenPass = {
  readonly program: Program;
  readonly destination: Target | null;
  readonly textures: readonly WebGLTexture[];
  readonly setUniforms: (program: Program) => void;
};

export type Look = {
  readonly exposure: number;
  readonly bloom: number;
  readonly widths: readonly [number, number, number];
};

export function screenPass(gl: Gl, pass: ScreenPass): void {
  const { program, destination, textures, setUniforms } = pass;
  gl.bindFramebuffer(gl.FRAMEBUFFER, destination ? destination.frame : null);
  const canvas = gl.canvas;
  const { w, h } = destination ?? { w: canvas.width, h: canvas.height };
  gl.viewport(0, 0, w, h);
  gl.useProgram(program.handle);
  textures.forEach((texture, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  });
  setUniforms(program);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

type Blur = { readonly from: Target; readonly half: Target; readonly to: Target };

function blurInto(gl: Gl, program: Program, { from, half, to }: Blur, width: number): void {
  const along = (source: Target, destination: Target, x: number, y: number) =>
    screenPass(gl, {
      program,
      destination,
      textures: [source.texture],
      setUniforms: () => {
        gl.uniform1i(program.at("uTex"), 0);
        gl.uniform2f(program.at("uDir"), x, y);
      },
    });
  along(from, half, width / from.w, 0);
  along(half, to, 0, width / half.h);
}

export function createBloom(gl: Gl, resources: Resources, composite: string) {
  const blur = resources.program(SCREEN_VERTEX, BLUR_FRAGMENT);
  const combine = resources.program(SCREEN_VERTEX, composite);
  return (targets: BloomTargets, look: Look, extra: (program: Program) => void) => {
    const { scene, h1, h2, q1, q2, e1, e2 } = targets;
    blurInto(gl, blur, { from: scene, half: h1, to: h2 }, look.widths[0]);
    blurInto(gl, blur, { from: h2, half: q1, to: q2 }, look.widths[1]);
    blurInto(gl, blur, { from: q2, half: e1, to: e2 }, look.widths[2]);
    screenPass(gl, {
      program: combine,
      destination: null,
      textures: [scene.texture, h2.texture, q2.texture, e2.texture],
      setUniforms: () => {
        ["uScene", "uB1", "uB2", "uB3"].forEach((name, i) => gl.uniform1i(combine.at(name), i));
        gl.uniform1f(combine.at("uExposure"), look.exposure);
        gl.uniform1f(combine.at("uBloom"), look.bloom);
        extra(combine);
      },
    });
  };
}
