import { createBloom } from "../gl/passes.ts";
import { trackResources } from "../gl/resources.ts";
import type { Gl } from "../gl/resources.ts";
import { keepBloomTargets } from "../gl/targets.ts";
import { createBoxes } from "./boxes.ts";
import { createClouds } from "./clouds.ts";
import { createPlate } from "./plate.ts";
import { CLOUD_FRAGMENT } from "./shaders/pointFragment.ts";
import { CLOUD_VERTEX } from "./shaders/pointVertex.ts";
import { ZOOM_COMPOSITE } from "./shaders/composite.ts";
import { createSpark } from "./spark.ts";

export function createZoomRenderer(gl: Gl, stop: AbortSignal) {
  const resources = trackResources(gl, stop);
  const isHdr = Boolean(gl.getExtension("EXT_color_buffer_float"));
  const points = resources.program(CLOUD_VERTEX, CLOUD_FRAGMENT);
  return {
    gl,
    isHdr,
    points,
    drawBoxes: createBoxes(gl, resources),
    plate: createPlate(gl, resources),
    spark: createSpark(gl, resources),
    bloom: isHdr ? createBloom(gl, resources, ZOOM_COMPOSITE) : null,
    targets: keepBloomTargets(gl, stop),
    clouds: createClouds(gl, resources, points, stop),
  };
}

export type ZoomRenderer = ReturnType<typeof createZoomRenderer>;
