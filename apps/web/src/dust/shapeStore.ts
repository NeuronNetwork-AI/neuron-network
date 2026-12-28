import type { Gl, Resources } from "./gl/resources.ts";
import { orderShape } from "./orderShape.ts";
import { GRAINS_WIDE } from "./shape.ts";
import type { ShapeOrder } from "./shapeOrder.ts";

export type StoredShape = {
  readonly place: WebGLTexture;
  readonly face: WebGLTexture;
  readonly ink: WebGLTexture;
};

export type ShapeStoreParts = {
  readonly count: number;
  readonly stop: AbortSignal;
  readonly onArrival: () => void;
};

export function createShapeStore(gl: Gl, resources: Resources, parts: ShapeStoreParts) {
  const { count, stop, onArrival } = parts;
  const kept = new Map<ShapeOrder, StoredShape | null>();
  const upload = (values: Float32Array): WebGLTexture => {
    const texture = resources.texture();
    const rows = count / GRAINS_WIDE;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, GRAINS_WIDE, rows, 0, gl.RGBA, gl.FLOAT, values);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return texture;
  };
  return (order: ShapeOrder): StoredShape | null => {
    const known = kept.get(order);
    if (known !== undefined) return known;
    kept.set(order, null);
    orderShape(order, count, ({ place, face, ink }) => {
      if (stop.aborted) return;
      kept.set(order, { place: upload(place), face: upload(face), ink: upload(ink) });
      onArrival();
    });
    return null;
  };
}
