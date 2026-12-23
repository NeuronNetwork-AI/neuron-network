import type { Program } from "./program.ts";
import type { Gl } from "./resources.ts";

export const POINT_BYTES = 12;

export function readPointAttributes(gl: Gl, program: Program): void {
  const layout = [
    { name: "aPos", type: gl.SHORT, normalized: false, offset: 0 },
    { name: "aNrm", type: gl.BYTE, normalized: true, offset: 6 },
    { name: "aAtt", type: gl.UNSIGNED_BYTE, normalized: false, offset: 9 },
  ];
  layout.forEach(({ name, type, normalized, offset }) => {
    const location = program.attribute(name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, type, normalized, POINT_BYTES, offset);
  });
}
