import { GRAIN_STAND } from "./grainStand.ts";

export const HOLD_FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2D;
layout(location = 0) out vec4 heldAt;
layout(location = 1) out vec4 heldLight;
${GRAIN_STAND}
void main() {
  Stand now = grainNow(ivec2(gl_FragCoord.xy));
  heldAt = vec4(now.at / uFrame, now.size, 1.0);
  heldLight = vec4(now.light, 1.0);
}`;
