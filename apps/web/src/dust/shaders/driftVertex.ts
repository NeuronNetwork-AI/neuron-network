import { FLOW } from "./flow.ts";

export const DRIFT_VERTEX = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uFrame;
uniform float uTime, uGrain, uPush;
out vec3 vInk; out float vSoft;
${FLOW}
const vec3 PINK = vec3(0.91, 0.55, 0.8);
const vec3 VIOLET = vec3(0.42, 0.28, 0.78);

vec3 chances(uint id, uint round) {
  uvec3 v = uvec3(id, round, id ^ 0x9e3779b9u) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3(v) / 4294967295.0;
}
void main() {
  vec3 place = chances(uint(gl_VertexID), 1u), look = chances(uint(gl_VertexID), 2u);
  bool isNear = look.x < 0.03;
  vec2 blown = fract(place.xy + vec2(0.011, -0.004) * (0.4 + place.z) * uTime + vec2(uPush * (0.02 + 0.07 * place.z), 0.0));
  vec2 at = (blown * 1.16 - 0.08) * uFrame;
  at += flow(at / uFrame.y, uTime) * uFrame.y * 0.03;
  float current = isNear ? 0.3 : 0.17 + 0.6 * ribbon(at / uFrame.y, uTime);
  float size = (isNear ? 2.6 : 0.7 + 0.6 * look.y) * (0.8 + 0.4 * place.z) * uGrain;
  float light = (isNear ? 0.5 : 0.35 + 0.65 * look.z) * current;
  vInk = (look.y < 0.6 ? VIOLET : PINK) * light * min(1.0, size * size / 1.44);
  size = max(size, 1.2);
  vSoft = clamp((size - 3.0) / 6.0, 0.0, 1.0);
  gl_PointSize = size;
  gl_Position = vec4(at.x / uFrame.x * 2.0 - 1.0, 1.0 - at.y / uFrame.y * 2.0, 0.0, 1.0);
}`;
