import { GRAINS_WIDE } from "../shape.ts";
import { FLOW } from "./flow.ts";

export const GRAIN_STAND = `
uniform sampler2D uPlaceA, uFaceA, uInkA, uPlaceB, uFaceB, uInkB;
uniform vec4 uLensA, uLensB;
uniform vec3 uTurnA, uTurnB;
uniform vec2 uFrame;
uniform float uMix, uTime, uPulse;
uniform bool uIsHeld;
${FLOW}
const vec3 KEY = vec3(-0.46, 0.58, 0.67);
const vec3 BONE = vec3(0.98, 0.95, 0.94);
struct Stand { vec2 at; vec3 light; float size; };

vec3 turned(vec3 p, vec3 by) {
  float c = cos(by.x), s = sin(by.x); p = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
  c = cos(by.y); s = sin(by.y); p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
  c = cos(by.z); s = sin(by.z); return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
}
Stand stand(vec4 place, vec4 face, vec4 ink, vec4 lens, vec3 turn, vec3 chance) {
  vec3 p = turned(place.xyz, turn), n = turned(face.xyz, turn);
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
Stand held(ivec2 cell) {
  vec4 at = texelFetch(uPlaceA, cell, 0);
  return Stand(at.xy * uFrame, texelFetch(uInkA, cell, 0).rgb, at.z);
}
Stand grainNow(ivec2 cell) {
  float id = float(cell.y * ${GRAINS_WIDE} + cell.x);
  vec3 chance = fract(sin(vec3(id * 0.129898, id * 0.078233, id * 0.037719)) * vec3(437.585453, 193.1375, 917.133));
  vec4 faceB = texelFetch(uFaceB, cell, 0);
  Stand a;
  if (uIsHeld) a = held(cell);
  else a = stand(texelFetch(uPlaceA, cell, 0), texelFetch(uFaceA, cell, 0), texelFetch(uInkA, cell, 0), uLensA, uTurnA, chance);
  Stand b = stand(texelFetch(uPlaceB, cell, 0), faceB, texelFetch(uInkB, cell, 0), uLensB, uTurnB, chance);
  float spread = uIsHeld ? 0.1 : 0.3;
  float k = clamp((uMix - mix(chance.x, faceB.w, 0.65) * spread) / (1.0 - spread), 0.0, 1.0);
  k = smoothstep(0.0, 1.0, sqrt(k));
  vec2 at = mix(a.at, b.at, k);
  float lifted = sin(3.14159265 * k) * (uIsHeld ? 0.3 : 1.0);
  at += lifted * uFrame.y * (flow(at / uFrame.y * 5.0 * 0.4, uTime) * (0.05 + 0.08 * chance.y) + (chance.zx - 0.5) * 0.06);
  return Stand(at, mix(a.light, b.light, k), mix(a.size, b.size, k));
}`;
