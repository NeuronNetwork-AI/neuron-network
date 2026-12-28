import { GRAINS_WIDE } from "../shape.ts";
import { GRAIN_STAND } from "./grainStand.ts";

export const GRAIN_VERTEX = `#version 300 es
precision highp float; precision highp sampler2D;
uniform float uGrain;
out vec3 vInk; out float vSoft;
${GRAIN_STAND}
void main() {
  Stand now = grainNow(ivec2(gl_VertexID % ${GRAINS_WIDE}, gl_VertexID / ${GRAINS_WIDE}));
  float size = now.size * uGrain;
  vInk = now.light * min(1.0, size * size / 1.44);
  size = max(size, 1.2);
  vSoft = clamp((size - 3.0) / 6.0, 0.0, 1.0);
  gl_PointSize = min(size, 60.0);
  gl_Position = vec4(now.at.x / uFrame.x * 2.0 - 1.0, 1.0 - now.at.y / uFrame.y * 2.0, 0.0, 1.0);
}`;
