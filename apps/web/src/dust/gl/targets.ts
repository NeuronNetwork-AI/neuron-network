import type { Gl } from "./resources.ts";

export type Target = {
  readonly texture: WebGLTexture;
  readonly frame: WebGLFramebuffer;
  readonly w: number;
  readonly h: number;
};

export type BloomTargets = {
  readonly scene: Target;
  readonly h1: Target;
  readonly h2: Target;
  readonly q1: Target;
  readonly q2: Target;
  readonly e1: Target;
  readonly e2: Target;
};

function createTarget(gl: Gl, w: number, h: number): Target {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const frame = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  return { texture, frame, w, h };
}

function freeTargets(gl: Gl, targets: BloomTargets): void {
  Object.values<Target>(targets).forEach(({ texture, frame }) => {
    gl.deleteTexture(texture);
    gl.deleteFramebuffer(frame);
  });
}

function createBloomTargets(gl: Gl, w: number, h: number): BloomTargets {
  const shrunk = (by: number) =>
    createTarget(gl, Math.max(1, Math.round(w / by)), Math.max(1, Math.round(h / by)));
  return {
    scene: createTarget(gl, w, h),
    h1: shrunk(2),
    h2: shrunk(2),
    q1: shrunk(4),
    q2: shrunk(4),
    e1: shrunk(8),
    e2: shrunk(8),
  };
}

export function keepBloomTargets(gl: Gl, stop: AbortSignal) {
  let kept: BloomTargets | null = null;
  stop.addEventListener("abort", () => kept && freeTargets(gl, kept));
  return (w: number, h: number): BloomTargets => {
    if (kept && kept.scene.w === w && kept.scene.h === h) return kept;
    if (kept) freeTargets(gl, kept);
    kept = createBloomTargets(gl, w, h);
    return kept;
  };
}
