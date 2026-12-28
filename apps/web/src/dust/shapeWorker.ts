import type { MadeShape, ShapeRequest } from "./shapeOrder.ts";
import { makeShape } from "./shapes/makeShape.ts";

self.addEventListener("message", ({ data }: MessageEvent<ShapeRequest>) => {
  const { id, order, count } = data;
  const shape = makeShape(order, count);
  const made: MadeShape = { id, shape };
  self.postMessage(made, {
    transfer: [shape.place.buffer, shape.face.buffer, shape.ink.buffer],
  });
});
