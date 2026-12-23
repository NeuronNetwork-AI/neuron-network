export const FLARE_VERTEX = `#version 300 es
uniform vec2 uC, uH;
out vec2 vP;
void main() {
  vec2 q = vec2(gl_VertexID == 1 || gl_VertexID == 2 || gl_VertexID == 4 ? 1.0 : -1.0, gl_VertexID >= 2 && gl_VertexID != 3 ? 1.0 : -1.0);
  if (gl_VertexID == 3) q = vec2(-1.0, -1.0);
  if (gl_VertexID == 5) q = vec2(-1.0, 1.0);
  vP = q;
  gl_Position = vec4(uC + q * uH, 0.0, 1.0);
}`;
