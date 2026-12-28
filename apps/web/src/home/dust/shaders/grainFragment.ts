export const GRAIN_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vInk; in float vSoft; out vec4 o;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  o = vec4(vInk * mix(exp(-r * r * 3.0), (1.0 - smoothstep(0.2, 1.0, r)) * 0.5, vSoft), 1.0);
}`;
