export const POINT_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vCol; in float vA; in float vSoft; uniform float uHalo; out vec4 o;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float core = mix(exp(-r * r * 9.0), 1.0 - smoothstep(0.55, 1.0, r), vSoft * 0.8);
  float a = (uHalo > 0.5 ? exp(-r * r * 2.4) * 0.07 : core) * vA;
  o = vec4(vCol * a, a);
}`;
