export const CLOUD_VERTEX = `#version 300 es
in vec3 aPos; in vec3 aNrm; in vec3 aAtt; in vec3 aSrc;
uniform mat4 uVP; uniform vec3 uEye;
uniform float uK, uPx, uSize, uAlpha, uTime, uKind, uExpand, uWave, uTarget, uIso, uNear, uMaxPx, uAsm, uPulse, uFront, uSpan, uBoost;
uniform vec3 uNucOff;
out vec3 vCol; out float vA;
const vec3 VIOLET = vec3(0.60, 0.27, 1.00), PINK = vec3(0.91, 0.55, 0.80), BONE = vec3(0.98, 0.97, 0.95);
void main() {
  vec3 p = aPos / 32767.0 * uK;
  vec3 n = normalize(aNrm + vec3(1e-4));
  float rnd = aAtt.y / 255.0;
  int part = int(aAtt.z + 0.5);
  if (uKind < 0.5) p -= uNucOff;
  float sz = 1.0, gat = 0.0, sIn = 1.0;
  if (uKind < 0.5 && part == 4) {
    gat = smoothstep(0.0, 0.25, uExpand);
    float f = clamp(gat * 1.5 - rnd * 0.5, 0.0, 1.0);
    sIn = 1.0 - f * f;
    p *= sIn;
    sz = mix(0.55, 1.0, sIn);
  }
  vec3 c; float a;
  if (uKind < 0.5) {
    float sig = (aAtt.x > 127.5 ? aAtt.x - 256.0 : aAtt.x) / 127.0;
    c = mix(VIOLET, PINK, smoothstep(-1.0, 0.0, sig) * (1.0 - smoothstep(0.0, 1.0, sig) * 0.4));
    if (part == 0) c = mix(PINK, BONE, 0.25);
    if (part == 4) c = mix(PINK, BONE, 0.75);
    float k = 1.0;
    float arrived = clamp((uFront - float(gl_VertexID)) / uSpan, 0.0, 1.0);
    if (uAsm < 1.0 || arrived < 1.0) {
      float id = float(gl_VertexID);
      vec3 h = fract(sin(vec3(id * 12.9898, id * 78.233, id * 37.719)) * 43758.5453) - 0.5;
      vec3 sc = normalize(h + 1e-3) * (1.4 + 1.6 * fract(h.x * 91.7)) * uK;
      k = min(clamp(uAsm * 1.8 - (abs(sig) * 0.55 + rnd * 0.25), 0.0, 1.0), arrived);
      k = 1.0 - pow(1.0 - k, 3.0);
      float sw = (1.0 - k) * (2.4 + uTime * 0.12);
      sc = vec3(sc.x * cos(sw) - sc.z * sin(sw), sc.y, sc.x * sin(sw) + sc.z * cos(sw));
      p = mix(sc, p, k);
    }
    float rim = pow(1.0 - abs(dot(n, normalize(uEye - p))), 2.4);
    a = (0.05 + 0.16 * rim) * (0.85 + 0.15 * sin(uTime * (1.0 + rnd * 2.5) + rnd * 50.0));
    float d = uPulse - sig;
    float front = exp(-pow(d / 0.03, 2.0)) * step(-8.0, uPulse);
    float trail = d > 0.0 ? exp(-d / 0.16) * 0.45 * step(-8.0, uPulse) : 0.0;
    c = mix(c, BONE, clamp(front, 0.0, 1.0) * 0.8);
    a += (front + trail) * 0.1;
    if (part == 6) a += exp(-pow((uPulse - 1.0) / 0.06, 2.0)) * 0.5;
    if (part == 4) {
      a = 0.25 * (1.0 + 0.5 * (1.0 - sIn) * step(0.001, gat)) * smoothstep(0.03, 0.4, sIn);
    }
    if (part == 0) a *= 1.0 - smoothstep(0.2, 0.6, uExpand);
    c = mix(mix(VIOLET, PINK, fract(float(gl_VertexID) * 0.618)), c, k);
    a = mix(0.04, a * uBoost, k);
  } else {
    float b = aAtt.x;
    bool tgt = abs(b - uTarget) < 0.5;
    float reach = length(p) / 4.6;
    float k = clamp((uExpand - 0.25) * 2.6 - reach * 0.6 - rnd * 0.15, 0.0, 1.0);
    float landed = step(0.999, k);
    float kt = k;
    k = 1.0 - (1.0 - k) * (1.0 - k);
    p = mix(aSrc, p, k);
    float age = uWave - b;
    float fresh = age >= 0.0 && age < 3.0 ? 1.0 - age / 3.0 : 0.0;
    c = tgt ? PINK : mix(VIOLET, PINK, 0.25);
    c = mix(c, BONE, fresh * 0.6);
    c = mix(mix(BONE, VIOLET, 0.3), c, smoothstep(0.6, 1.0, k));
    a = (part == 9 ? 0.21 : 0.045) * (1.0 + fresh * 2.2 + (tgt ? 0.8 : 0.0));
    a *= tgt ? 1.0 : uIso;
    a *= 1.0 - 0.65 * pow(abs(dot(n, normalize(uEye - p))), 6.0);
    a *= mix(2.0, 1.0, smoothstep(0.55, 1.0, kt)) * smoothstep(0.08, 0.22, kt);
    a *= mix(0.35, 1.0, clamp(dot(p, normalize(uEye)) / 4.6 * 0.5 + 0.5, 0.0, 1.0));
  }
  gl_Position = uVP * vec4(p, 1.0);
  float w = gl_Position.w;
  float px = uSize * uPx / max(w, 1e-4) * sz;
  a *= smoothstep(uNear, uNear * 3.0, w);
  a *= min(1.0, px / 1.2);
  a *= min(1.0, uMaxPx / max(px, 1.0));
  gl_PointSize = clamp(px, 1.2, uMaxPx);
  vA = a * uAlpha;
  if (vA < 0.0008) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vCol = c;
}`;
