export const FLARE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vP; uniform vec2 uPx; uniform float uI, uB; out vec4 o;
void main() {
  float r = length(vP * uPx);
  float rc = 2.0 + uPx.y * 0.012;
  float core = 1.0 - smoothstep(rc - 0.8, rc + 0.8, r);
  float glow = exp(-r / (rc * 2.2)) * 0.5;
  vec3 c = vec3(1.0, 0.96, 0.99) * core * 2.2 * uI + vec3(0.9, 0.82, 0.92) * glow * uI * 0.45;
  o = vec4(c, 0.0);
}`;
