export const FLOW = `
vec2 flow(vec2 p, float time) {
  vec2 f = p * 2.0; float t = time * 0.12;
  vec2 slow = vec2(sin(f.y * 1.3 + t + 2.0 * sin(f.x * 0.8 - t)), cos(f.x * 1.2 - t + 2.0 * sin(f.y * 0.7 + t)));
  return slow + 0.55 * vec2(sin(f.y * 3.1 - t * 2.0), cos(f.x * 2.9 + t * 2.0));
}
float ribbon(vec2 p, float time) {
  vec2 bent = p + 0.16 * flow(p * 0.8, time);
  float t = time * 0.05;
  float wave = sin(bent.y * 5.0 - bent.x * 2.1 + t) + 0.7 * sin(bent.x * 3.3 + bent.y * 2.4 - t * 1.7);
  return pow(smoothstep(0.1, 1.7, wave), 1.6);
}`;
