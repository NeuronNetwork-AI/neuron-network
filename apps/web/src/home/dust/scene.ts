import type { Vec3 } from "../math/vec3.ts";
import type { MakeShape } from "./shape.ts";

export type FrameSize = { readonly width: number; readonly height: number };

export type Lens = { readonly x: number; readonly y: number; readonly scale: number };

export type Scene = {
  readonly make: MakeShape;
  readonly lens: (size: FrameSize) => Lens;
  readonly turn: (seconds: number) => Vec3;
};
