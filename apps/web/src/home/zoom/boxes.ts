import type { Mat4 } from "../math/mat4.ts";
import type { Program } from "../gl/program.ts";
import type { Gl, Resources } from "../gl/resources.ts";
import { EDGES, FACES, verticesOf } from "./boxGeometry.ts";
import type { Box } from "./scene.ts";
import { BOX_FRAGMENT } from "./shaders/boxFragment.ts";
import { BOX_VERTEX } from "./shaders/boxVertex.ts";

export const MOST_BOXES = 400;
const FLOATS = 11;

export function packBoxes(into: Float32Array, boxes: readonly Box[]): number {
  const kept = boxes.slice(0, MOST_BOXES);
  kept.forEach(({ c, s, col, a, scale }, n) =>
    into.set([...c, s, ...col, a, ...scale], n * FLOATS),
  );
  return kept.length;
}

type Shape = { readonly array: WebGLVertexArrayObject; readonly n: number };

function createShape(
  gl: Gl,
  resources: Resources,
  program: Program,
  indices: readonly number[],
  instances: WebGLBuffer,
): Shape {
  const array = resources.vertexArray();
  gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, resources.buffer());
  gl.bufferData(gl.ARRAY_BUFFER, verticesOf(indices), gl.STATIC_DRAW);
  const position = program.attribute("aPos");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, instances);
  [
    ["iBox", 4, 0],
    ["iCol", 4, 16],
    ["iScale", 3, 32],
  ].forEach(([name, size, offset]) => {
    const location = program.attribute(String(name));
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, Number(size), gl.FLOAT, false, 44, Number(offset));
    gl.vertexAttribDivisor(location, 1);
  });
  return { array, n: indices.length };
}

export function createBoxes(gl: Gl, resources: Resources) {
  const program = resources.program(BOX_VERTEX, BOX_FRAGMENT);
  const packed = new Float32Array(MOST_BOXES * FLOATS);
  const instances = resources.buffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, instances);
  gl.bufferData(gl.ARRAY_BUFFER, packed.byteLength, gl.DYNAMIC_DRAW);
  const edges = createShape(gl, resources, program, EDGES, instances);
  const faces = createShape(gl, resources, program, FACES, instances);
  return (vp: Mat4, boxes: readonly Box[], faceAlpha: number): void => {
    const count = packBoxes(packed, boxes);
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, packed, 0, count * FLOATS);
    gl.useProgram(program.handle);
    gl.uniformMatrix4fv(program.at("uVP"), false, vp);
    gl.uniform1f(program.at("uFace"), faceAlpha);
    gl.bindVertexArray(faces.array);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, faces.n, count);
    gl.uniform1f(program.at("uFace"), 2.2);
    gl.bindVertexArray(edges.array);
    gl.drawArraysInstanced(gl.LINES, 0, edges.n, count);
  };
}
