export const DEVELOP_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uScene, uB1, uB2, uB3; uniform float uExposure, uBloom; out vec4 o;
vec3 film(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float grit(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 glow = texture(uB1, vUv).rgb * 0.45 + texture(uB2, vUv).rgb * 0.32 + texture(uB3, vUv).rgb * 0.23;
  vec3 c = pow(film((texture(uScene, vUv).rgb + uBloom * glow) * uExposure), vec3(1.0 / 1.35));
  c = max(c + (grit(gl_FragCoord.xy) - 0.5) / 255.0, 0.0);
  o = vec4(c, max(c.r, max(c.g, c.b)));
}`;
