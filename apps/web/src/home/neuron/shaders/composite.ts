export const NEURON_COMPOSITE = `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uScene, uB1, uB2, uB3; uniform float uExposure, uBloom; uniform vec2 uFade; out vec4 o;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec3 hdr = texture(uScene, vUv).rgb + (texture(uB1, vUv).rgb * 0.55 + texture(uB2, vUv).rgb * 0.75 + texture(uB3, vUv).rgb * 1.0) * uBloom;
  vec3 c = aces(hdr * uExposure);
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  vec2 e = smoothstep(vec2(0.0), uFade, vUv) * smoothstep(vec2(0.0), uFade, 1.0 - vUv);
  float a = clamp(max(c.r, max(c.g, c.b)) * 1.2, 0.0, 1.0) * e.x * e.y;
  o = vec4(min(c * e.x * e.y, vec3(a)), a);
}`;
