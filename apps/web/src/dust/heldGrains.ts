import type { Gl, Resources } from "./gl/resources.ts";
import { SCREEN_VERTEX } from "./gl/screenVertex.ts";
import { setMoment } from "./moment.ts";
import type { Moment } from "./moment.ts";
import { HOLD_FRAGMENT } from "./shaders/holdFragment.ts";
import { GRAINS_WIDE } from "./shape.ts";
import type { StoredShape } from "./shapeStore.ts";

type Hold = { readonly frame: WebGLFramebuffer; readonly shape: StoredShape };

function createHold(gl: Gl, resources: Resources, rows: number): Hold {
  const frame = resources.framebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  const attached = (slot: number): WebGLTexture => {
    const texture = resources.texture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, GRAINS_WIDE, rows);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, slot, gl.TEXTURE_2D, texture, 0);
    return texture;
  };
  const place = attached(gl.COLOR_ATTACHMENT0);
  const ink = attached(gl.COLOR_ATTACHMENT1);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  return { frame, shape: { place, face: place, ink } };
}

export function createHeldGrains(gl: Gl, resources: Resources, count: number) {
  const program = resources.program(SCREEN_VERTEX, HOLD_FRAGMENT);
  const rows = count / GRAINS_WIDE;
  let held = createHold(gl, resources, rows);
  let spare = createHold(gl, resources, rows);
  const hold = (moment: Moment): void => {
    const next = spare;
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.frame);
    gl.viewport(0, 0, GRAINS_WIDE, rows);
    gl.useProgram(program.handle);
    setMoment(gl, program, moment, held.shape);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    spare = held;
    held = next;
  };
  return { hold, shape: () => held.shape };
}
