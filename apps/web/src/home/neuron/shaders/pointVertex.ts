export const POINT_VERTEX = `#version 300 es
in vec3 aPos; in vec3 aNrm; in vec3 aAtt;
uniform mat3 uRot, uInst; uniform vec3 uOffset; uniform vec2 uView, uCenter;
uniform float uScale, uInstScale, uDpr, uTime, uPulse, uSize, uMotion, uGain, uHdr, uAssemble, uFront, uSpan, uBoost;
out vec3 vCol; out float vA; out float vSoft;
const vec3 VIOLET = vec3(0.60, 0.27, 1.00), PINK = vec3(0.91, 0.55, 0.80), BONE = vec3(0.98, 0.97, 0.95);
const vec3 KEY = vec3(-0.46, 0.58, 0.67);
void main() {
  float sig = (aAtt.x > 127.5 ? aAtt.x - 256.0 : aAtt.x) / 127.0;
  float rnd = aAtt.y / 255.0;
  int part = int(aAtt.z + 0.5);
  vec3 p = aPos / 32767.0;
  if (part == 7) {
    float t = uTime * 0.05 + rnd * 40.0;
    p += vec3(sin(t), cos(t * 1.3), sin(t * 0.7 + 1.0)) * 0.07 * uMotion;
  }
  float k = 1.0;
  float arrived = part < 7 ? clamp((uFront - float(gl_VertexID)) / uSpan, 0.0, 1.0) : 1.0;
  if (part < 7 && (uAssemble < 1.0 || arrived < 1.0)) {
    float id = float(gl_VertexID);
    vec3 h = fract(sin(vec3(id * 12.9898, id * 78.233, id * 37.719)) * 43758.5453) - 0.5;
    vec3 scatter = normalize(h + 1e-3) * (1.4 + 1.6 * fract(h.x * 91.7));
    k = min(clamp(uAssemble * 1.8 - (abs(sig) * 0.55 + rnd * 0.25), 0.0, 1.0), arrived);
    k = 1.0 - pow(1.0 - k, 3.0);
    float sw = (1.0 - k) * (2.4 + uTime * 0.12 * uMotion);
    scatter = vec3(scatter.x * cos(sw) - scatter.z * sin(sw), scatter.y, scatter.x * sin(sw) + scatter.z * cos(sw));
    p = mix(scatter, p, k);
  }
  vec3 n = normalize(uRot * (uInst * aNrm) + vec3(1e-4));
  p = uRot * (uInst * p * uInstScale + uOffset);
  p += n * 0.005 * sin(uTime * 1.1 + sig * 7.0) * uMotion * (part == 7 ? 0.0 : 1.0);
  float persp = 1.0 / (2.8 - p.z);
  gl_Position = vec4(p.xy * persp * uScale / uView + uCenter, 0.0, 1.0);

  float rim = pow(1.0 - abs(n.z), 2.4);
  float key = max(dot(n, KEY), 0.0);
  float tw = mix(1.0, 0.8 + 0.2 * sin(uTime * (1.0 + rnd * 2.5) + rnd * 50.0), uMotion);

  float d = uPulse - sig;
  float front = exp(-pow(d / 0.03, 2.0));
  float trail = d > 0.0 ? exp(-d / 0.16) * 0.45 : 0.0;
  float ap = (front + trail) * step(-8.0, uPulse);

  vec3 c; float a; float size = 1.0;
  if (part == 4) {
    c = mix(PINK, BONE, 0.7); a = 0.10; size = 1.25;
  } else if (part == 7) {
    c = mix(VIOLET, PINK, rnd); a = 0.05 + 0.05 * rnd; size = 0.8;
  } else if (part == 8) {
    float tail = rnd;
    c = mix(BONE, PINK, tail); a = 0.32 * pow(1.0 - tail, 1.3); size = 2.6 * (1.0 - 0.6 * tail);
  } else {
    float toSoma = smoothstep(-1.0, 0.0, sig) * (1.0 - smoothstep(0.0, 1.0, sig) * 0.4);
    c = mix(VIOLET, PINK, toSoma);
    if (part == 0) c = mix(PINK, BONE, 0.25);
    if (part == 3) c = mix(PINK, VIOLET, 0.35);
    if (part == 5) { c = mix(PINK, BONE, 0.3); size = 0.75; }
    if (part == 6) { c = mix(PINK, BONE, 0.45); size = 0.9; }
    a = (0.04 + 0.15 * rim + 0.07 * key) * tw;
    if (part == 6) a = a * 0.6 + exp(-pow((uPulse - 1.0) / 0.06, 2.0)) * 0.55;
  }
  c = mix(c, BONE, clamp(front, 0.0, 1.0) * 0.8);
  a += ap * 0.1 * (part == 7 || part == 4 || part == 8 ? 0.0 : 1.0);
  if (part < 7) {
    c = mix(mix(VIOLET, PINK, fract(float(gl_VertexID) * 0.618)), c, k);
    a = mix(0.04, a * uBoost, k);
  }

  float coc = part == 8 ? 0.0 : clamp(abs(p.z) - 0.12, 0.0, 1.6);
  size *= 1.0 + coc * 2.0;
  a /= 1.0 + coc * 2.8;
  a *= smoothstep(1.95, 1.45, p.z);
  vSoft = part == 8 ? 1.0 : min(coc, 1.0);
  vA = a * uGain * mix(1.0, 1.6, uHdr);
  vCol = c;
  gl_PointSize = uSize * persp * uDpr * size * (1.0 + front * 0.4);
}`;
