export const SILK_FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uWide;
uniform float uScale;
uniform float uHero;
out vec4 frag;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 6; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
  return v;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime * 0.035;

  vec2 q = vec2(fbm(p * 1.3 + vec2(0.0, t)), fbm(p * 1.3 + vec2(5.2, 1.3) - t));
  vec2 r = vec2(fbm(p * 1.3 + 3.0 * q + vec2(1.7, 9.2) + 0.6 * t),
                fbm(p * 1.3 + 3.0 * q + vec2(8.3, 2.8) - 0.4 * t));
  float f = fbm(p * 1.3 + 3.2 * r);

  vec3 ground = vec3(0.043, 0.039, 0.059);
  vec3 purple = vec3(0.600, 0.271, 1.000);
  vec3 pink = vec3(0.910, 0.549, 0.796);
  float body = smoothstep(0.22, 0.88, f);
  float sheen = pow(abs(sin((f + r.x) * 9.0)), 48.0) * smoothstep(0.28, 0.80, f);
  float glint = pow(abs(sin((f - r.y) * 13.0)), 90.0) * smoothstep(0.45, 0.90, f);
  float fiber = 0.82 + 0.18 * noise(gl_FragCoord.xy * vec2(0.9, 0.06) / uScale + r * 40.0);
  vec3 silk = mix(vec3(0.0), purple * 0.36, body);
  silk = mix(silk, pink * 0.78, body * body * 0.42);
  silk = mix(silk, pink, clamp((sheen * 1.0 + glint * 0.7) * fiber, 0.0, 0.94));

  float heroSide = mix(0.5, 0.14 + 0.86 * smoothstep(0.08, 0.62, uv.x), uWide);
  float heroVign = smoothstep(1.65, 0.20, length(uv - vec2(mix(0.5, 0.70, uWide), 0.50)));
  float hero = heroSide * heroVign * smoothstep(0.02, 0.34, uv.y);
  float edge = smoothstep(0.30, 0.75, abs(uv.x - 0.5) * 2.0);
  float calm = mix(0.0, 0.07, edge);
  vec3 col = ground + silk * mix(calm, hero * 0.55, uHero);

  col += (hash(gl_FragCoord.xy + fract(uTime * 0.37) * 211.0) - 0.5) * 0.022;
  frag = vec4(max(col, 0.0), 1.0);
}`;
