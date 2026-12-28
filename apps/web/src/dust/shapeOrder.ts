import type { Shape } from "./shape.ts";
import type { NAMED_SHAPES } from "./shapes/makeShape.ts";
import type { Picture } from "./shapes/picture.ts";

export type ShapeOrder = keyof typeof NAMED_SHAPES | Picture;

export type ShapeRequest = {
  readonly id: number;
  readonly order: ShapeOrder;
  readonly count: number;
};

export type MadeShape = { readonly id: number; readonly shape: Shape };
