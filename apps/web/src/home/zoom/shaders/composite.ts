export const ZOOM_COMPOSITE = `#version 300 es
precision highp float; in vec2 vUv; uniform sampler2D uScene, uB1, uB2, uB3; uniform float uExposure, uBloom; out vec4 o;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec3 h = texture(uScene, vUv).rgb + (texture(uB1, vUv).rgb * 0.5 + texture(uB2, vUv).rgb * 0.7 + texture(uB3, vUv).rgb * 0.9) * uBloom;
  vec3 c = aces(h * uExposure);
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  float a = clamp(max(c.r, max(c.g, c.b)) * 1.2, 0.0, 1.0);
  o = vec4(min(c, vec3(a)), a);
}`;
