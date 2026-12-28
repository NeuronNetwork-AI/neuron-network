import type { Gl, Resources } from "../gl/resources.ts";
import { GRAINS_WIDE } from "./shape.ts";
import type { MakeShape } from "./shape.ts";

export type StoredShape = {
  readonly place: WebGLTexture;
  readonly face: WebGLTexture;
  readonly ink: WebGLTexture;
};

export function createShapeStore(gl: Gl, resources: Resources, count: number) {
  const kept = new Map<MakeShape, StoredShape>();
  const upload = (values: Float32Array): WebGLTexture => {
    const texture = resources.texture();
    const rows = count / GRAINS_WIDE;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, GRAINS_WIDE, rows, 0, gl.RGBA, gl.FLOAT, values);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return texture;
  };
  return (make: MakeShape): StoredShape => {
    const known = kept.get(make);
    if (known) return known;
    const { place, face, ink } = make(count);
    const stored = { place: upload(place), face: upload(face), ink: upload(ink) };
    kept.set(make, stored);
    return stored;
  };
}
