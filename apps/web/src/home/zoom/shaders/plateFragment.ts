export const PLATE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uTex; uniform vec2 uTexSize, uClip; uniform float uSweep, uSweepAmp, uAlpha; out vec4 o;
void main() {
  float v = texture(uTex, vUv).r;
  vec3 deep = vec3(0.043, 0.039, 0.059), violet = vec3(0.32, 0.16, 0.62), pink = vec3(0.91, 0.55, 0.80), bone = vec3(0.98, 0.97, 0.95);
  vec3 c = v < 0.4 ? mix(deep, violet, v / 0.4) : v < 0.75 ? mix(violet, pink, (v - 0.4) / 0.35) : mix(pink, bone, (v - 0.75) / 0.25);
  if (v < 0.004) c = deep * 0.6;
  float band = exp(-pow((vUv.x - uSweep) / 0.035, 2.0)) * uSweepAmp;
  c *= 0.6 + 1.15 * band;
  vec2 cell = vUv * uTexSize, f = fract(cell), w = fwidth(cell);
  float px = 1.0 / max(w.x, 1e-5);
  float edge = (px > 6.0) ? max(1.0 - smoothstep(0.0, w.x * 1.5, f.x), 1.0 - smoothstep(0.0, w.y * 1.5, f.y)) : 0.0;
  c *= 1.0 - edge * 0.85;
  float clip = smoothstep(uClip.x, uClip.y, gl_FragCoord.x);
  o = vec4(c * uAlpha * clip, uAlpha * clip);
}`;
