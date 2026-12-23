export const PLATE_VERTEX = `#version 300 es
in vec2 aUv; uniform mat4 uVP; uniform vec2 uSize; uniform float uZ, uFlip; out vec2 vUv;
void main() {
  gl_Position = uVP * vec4((aUv.x - 0.5) * uSize.x, (0.5 - aUv.y) * uSize.y, uZ, 1.0);
  vUv = uFlip > 0.5 ? vec2(1.0 - aUv.x, aUv.y) : aUv;
}`;
