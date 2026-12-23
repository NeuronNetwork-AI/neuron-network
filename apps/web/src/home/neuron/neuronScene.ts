import { POINT_BYTES } from "../gl/attributes.ts";
import { createBloom } from "../gl/passes.ts";
import { trackResources } from "../gl/resources.ts";
import type { Gl } from "../gl/resources.ts";
import { keepBloomTargets } from "../gl/targets.ts";
import { makeDust } from "../points/dust.ts";
import { CellBuffer, freeBuffer, pointBuffer } from "../points/cellBuffer.ts";
import { NEURON_COMPOSITE } from "./shaders/composite.ts";
import { POINT_FRAGMENT } from "./shaders/pointFragment.ts";
import { POINT_VERTEX } from "./shaders/pointVertex.ts";
import { SPARKS } from "./sparks.ts";

export function createNeuronScene(gl: Gl, random: () => number, stop: AbortSignal) {
  const resources = trackResources(gl, stop);
  const program = resources.program(POINT_VERTEX, POINT_FRAGMENT);
  const isHdr = Boolean(gl.getExtension("EXT_color_buffer_float"));
  const bloom = isHdr ? createBloom(gl, resources, NEURON_COMPOSITE) : null;
  const dust = pointBuffer(gl, program, makeDust(random), gl.STATIC_DRAW);
  const sparks = pointBuffer(gl, program, SPARKS * POINT_BYTES, gl.DYNAMIC_DRAW);
  stop.addEventListener("abort", () => [dust, sparks].forEach((kept) => freeBuffer(gl, kept)));
  return {
    gl,
    program,
    bloom,
    dust,
    sparks,
    sparkData: new DataView(new ArrayBuffer(SPARKS * POINT_BYTES)),
    cell: new CellBuffer(gl, program, stop),
    targets: keepBloomTargets(gl, stop),
  };
}

export type NeuronScene = ReturnType<typeof createNeuronScene>;
