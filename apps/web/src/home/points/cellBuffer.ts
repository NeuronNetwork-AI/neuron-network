import { POINT_BYTES, readPointAttributes } from "../gl/attributes.ts";
import type { Program } from "../gl/program.ts";
import type { Gl } from "../gl/resources.ts";
import type { Points } from "./pointsDownload.ts";

export type PointBuffer = {
  readonly array: WebGLVertexArrayObject;
  readonly buffer: WebGLBuffer;
};

export function pointBuffer(
  gl: Gl,
  program: Program,
  contents: Uint8Array<ArrayBuffer> | number,
  usage: number,
): PointBuffer {
  const array = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  if (typeof contents === "number") gl.bufferData(gl.ARRAY_BUFFER, contents, usage);
  else gl.bufferData(gl.ARRAY_BUFFER, contents, usage);
  readPointAttributes(gl, program);
  return { array, buffer };
}

export function freeBuffer(gl: Gl, { array, buffer }: PointBuffer): void {
  gl.deleteVertexArray(array);
  gl.deleteBuffer(buffer);
}

export class CellBuffer {
  count = 0;
  gain = 1;
  stored: PointBuffer | null = null;
  #sent = 0;
  readonly #gl: Gl;
  readonly #program: Program;

  constructor(gl: Gl, program: Program, stop: AbortSignal) {
    this.#gl = gl;
    this.#program = program;
    stop.addEventListener("abort", () => this.stored && freeBuffer(gl, this.stored));
  }

  receive({ cell, total, got, bytes }: Points): void {
    const gl = this.#gl;
    if (!this.stored || this.count !== cell) {
      this.count = cell;
      this.gain = total / cell;
      this.#sent = 0;
      if (this.stored) freeBuffer(gl, this.stored);
      this.stored = pointBuffer(gl, this.#program, cell * POINT_BYTES, gl.STATIC_DRAW);
    }
    if (got <= this.#sent) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stored.buffer);
    const fresh = bytes.subarray(this.#sent * POINT_BYTES, got * POINT_BYTES);
    gl.bufferSubData(gl.ARRAY_BUFFER, this.#sent * POINT_BYTES, fresh);
    this.#sent = got;
  }
}
