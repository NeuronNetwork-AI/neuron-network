import { GRAINS_WIDE } from "../shape.ts";
import { FLOW } from "./flow.ts";

export const GRAIN_VERTEX = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uPlaceA, uFaceA, uInkA, uPlaceB, uFaceB, uInkB;
uniform vec4 uLensA, uLensB;
uniform vec3 uTurnA, uTurnB;
uniform vec2 uFrame;
uniform float uMix, uTime, uPulse, uGrain, uHaze;
out vec3 vInk; out float vSoft;
${FLOW}
const vec3 KEY = vec3(-0.46, 0.58, 0.67);
const vec3 BONE = vec3(0.98, 0.95, 0.94);
struct Stand { vec2 at; vec3 light; float size; };

vec3 turned(vec3 p, vec3 by) {
  float c = cos(by.x), s = sin(by.x); p = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
  c = cos(by.y); s = sin(by.y); p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
  c = cos(by.z); s = sin(by.z); return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
}
Stand haze(vec3 place, vec4 ink, float grain) {
  vec2 blown = fract(place.xy + vec2(0.011, -0.004) * (0.4 + place.z) * uTime);
  vec2 at = (blown * 1.16 - 0.08) * uFrame;
  at += flow(at / uFrame.y, uTime) * uFrame.y * 0.03;
  float current = ribbon(at / uFrame.y, uTime);
  float near = step(2.0, grain);
  return Stand(at, ink.rgb * uHaze * mix(0.05 + current, 0.3, near), grain * (0.8 + 0.4 * place.z));
}
Stand body(vec4 place, vec3 face, vec4 ink, vec4 lens, vec3 turn, vec3 chance) {
  vec3 p = turned(place.xyz, turn), n = turned(face, turn);
  float nearness = lens.w / max(lens.w - p.z, 0.05 * lens.w);
  vec2 at = lens.xy + vec2(p.x, -p.y) * lens.z * nearness;
  at += flow(at / uFrame.y * 2.0 + chance.xy * 0.6, uTime * 1.6) * lens.z * 0.0035;
  float rim = pow(clamp(1.0 - abs(n.z), 0.0, 1.0), 2.2), key = max(dot(n, KEY), 0.0);
  float ahead = uPulse - place.w;
  float front = exp(-ahead * ahead / 0.0022), trail = ahead > 0.0 ? exp(-ahead / 0.2) * 0.5 : 0.0;
  float pulse = place.w < -4.0 ? 0.0 : front + trail;
  vec3 light = mix(ink.rgb, BONE, clamp(front, 0.0, 1.0) * 0.6) * (0.34 + 0.55 * rim + 0.4 * key + pulse * 1.4);
  float blur = smoothstep(0.12, 0.9, abs(p.z));
  float wide = 1.0 + 1.6 * blur;
  return Stand(at, light / (wide * wide), ink.w * nearness * wide);
}
Stand stand(vec4 place, vec4 face, vec4 ink, vec4 lens, vec3 turn, vec3 chance) {
  if (ink.w > 9.5) return haze(place.xyz, ink, ink.w - 10.0);
  return body(place, face.xyz, ink, lens, turn, chance);
}
void main() {
  ivec2 cell = ivec2(gl_VertexID % ${GRAINS_WIDE}, gl_VertexID / ${GRAINS_WIDE});
  float id = float(gl_VertexID);
  vec3 chance = fract(sin(vec3(id * 0.129898, id * 0.078233, id * 0.037719)) * vec3(437.585453, 193.1375, 917.133));
  vec4 faceB = texelFetch(uFaceB, cell, 0);
  Stand a = stand(texelFetch(uPlaceA, cell, 0), texelFetch(uFaceA, cell, 0), texelFetch(uInkA, cell, 0), uLensA, uTurnA, chance);
  Stand b = stand(texelFetch(uPlaceB, cell, 0), faceB, texelFetch(uInkB, cell, 0), uLensB, uTurnB, chance);
  float k = clamp((uMix - mix(chance.x, faceB.w, 0.65) * 0.5) / 0.5, 0.0, 1.0);
  k = k * k * k * (k * (k * 6.0 - 15.0) + 10.0);
  vec2 at = mix(a.at, b.at, k);
  float lifted = sin(3.14159265 * k);
  at += lifted * uFrame.y * (flow(at / uFrame.y * 5.0 * 0.4, uTime) * (0.05 + 0.08 * chance.y) + (chance.zx - 0.5) * 0.06);
  float size = mix(a.size, b.size, k) * uGrain;
  vInk = mix(a.light, b.light, k) * min(1.0, size * size / 1.44);
  size = max(size, 1.2);
  vSoft = clamp((size - 3.0) / 6.0, 0.0, 1.0);
  gl_PointSize = min(size, 60.0);
  gl_Position = vec4(at.x / uFrame.x * 2.0 - 1.0, 1.0 - at.y / uFrame.y * 2.0, 0.0, 1.0);
}`;
