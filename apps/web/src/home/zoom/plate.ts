import type { Program } from "../gl/program.ts";
import type { Mat4 } from "../math/mat4.ts";
import type { Gl, Resources } from "../gl/resources.ts";
import type { Framing } from "./camera.ts";
import { PLATE_H, PLATE_W, TEXTURE_H, TEXTURE_W } from "./layout.ts";
import type { Plate } from "./scene.ts";
import { PLATE_FRAGMENT } from "./shaders/plateFragment.ts";
import { PLATE_VERTEX } from "./shaders/plateVertex.ts";

const CORNERS = [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1];

function upload(gl: Gl, texture: WebGLTexture, image: HTMLImageElement): void {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function flatQuad(gl: Gl, resources: Resources, program: Program): WebGLVertexArrayObject {
  const array = resources.vertexArray();
  gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, resources.buffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(CORNERS), gl.STATIC_DRAW);
  const corner = program.attribute("aUv");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  return array;
}

export function createPlate(gl: Gl, resources: Resources) {
  const program = resources.program(PLATE_VERTEX, PLATE_FRAGMENT);
  const array = flatQuad(gl, resources, program);
  const texture = resources.texture();

  function draw(vp: Mat4, plate: Plate, { widthShare: f }: Framing): void {
    gl.useProgram(program.handle);
    gl.uniformMatrix4fv(program.at("uVP"), false, vp);
    gl.uniform2f(program.at("uSize"), PLATE_W, PLATE_H);
    gl.uniform2f(program.at("uTexSize"), TEXTURE_W, TEXTURE_H);
    gl.uniform1f(program.at("uSweep"), plate.sweep);
    gl.uniform1f(program.at("uSweepAmp"), plate.sweepAmp ?? 1);
    gl.uniform1f(program.at("uAlpha"), plate.alpha);
    gl.uniform1f(program.at("uZ"), plate.z ?? 0);
    gl.uniform1f(program.at("uFlip"), plate.flip ?? 0);
    const start = (1 - f) * gl.canvas.width;
    gl.uniform2f(program.at("uClip"), f < 1 ? start * 1.06 : -2, f < 1 ? start * 1.24 : -1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(program.at("uTex"), 0);
    gl.bindVertexArray(array);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  const receive = (image: HTMLImageElement) => upload(gl, texture, image);
  return { draw, receive };
}
