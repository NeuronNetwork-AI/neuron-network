import { AT_REST, pulseAt } from "../actionPotential.ts";
import { mulv, viewRotation } from "../math/mat3.ts";
import { add, scale } from "../math/vec3.ts";
import type { Anchors } from "../points/anchors.ts";
import type { Placed } from "../points/placer.ts";
import type { Shot } from "./drawCells.ts";
import { neighbourPulse } from "./firing.ts";
import type { Firing } from "./firing.ts";
import { NEIGHBOURS } from "./neighbours.ts";
import { fillSparks } from "./sparks.ts";
import type { View } from "./view.ts";

export type Moment = {
  readonly now: number;
  readonly assembled: number;
  readonly placed: Placed;
  readonly isStill: boolean;
};

export function sparksInFlight(
  data: DataView,
  firing: Firing,
  anchors: Anchors | null,
  now: number,
): number {
  const crossing = firing.crossing;
  if (!crossing || !anchors || now < crossing.depart) return 0;
  const neighbour = NEIGHBOURS[crossing.from];
  if (!neighbour) return 0;
  const from = add(scale(mulv(neighbour.rot, anchors.out), neighbour.s), neighbour.off);
  return fillSparks(data, { from, to: anchors.in, leftAt: crossing.depart }, now);
}

type ShotParts = {
  readonly view: View;
  readonly firing: Firing;
  readonly canvas: HTMLCanvasElement;
  readonly sparkCount: number;
  readonly dpr: number;
};

export function shotOf(moment: Moment, parts: ShotParts): Shot {
  const { view, firing, canvas, sparkCount, dpr } = parts;
  const { now, isStill } = moment;
  return {
    ...moment,
    rotation: viewRotation(view.yaw + view.leanX, view.pitch + view.leanY),
    dpr,
    sparkCount,
    shortSide: Math.min(canvas.clientWidth, canvas.clientHeight),
    pulse: pulseAt(now, firing.pulseStart),
    neighbourPulses: NEIGHBOURS.map((_, index) =>
      isStill ? AT_REST : neighbourPulse(firing, index, now),
    ),
  };
}
