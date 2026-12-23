import { POINT_BYTES, readPointAttributes } from "../gl/attributes.ts";
import type { Program } from "../gl/program.ts";
import type { Gl, Resources } from "../gl/resources.ts";
import type { Vec3 } from "../math/vec3.ts";
import { CellBuffer } from "../points/cellBuffer.ts";
import type { CloudFile } from "../points/cloudFile.ts";
import type { Points } from "../points/pointsDownload.ts";
import { createArrivals } from "./arrivals.ts";
import type { Arrivals } from "./arrivals.ts";
import { pairSources } from "./nucleus.ts";

export type Cloud = {
  readonly array: WebGLVertexArrayObject;
  readonly count: number;
  readonly gain: number;
};

type Blocks = Cloud & { readonly view: DataView; isPaired: boolean };

type CloudParts = {
  readonly gl: Gl;
  readonly resources: Resources;
  readonly program: Program;
};

function blocksFrom({ gl, resources, program }: CloudParts, { count, bytes }: CloudFile): Blocks {
  const array = resources.vertexArray();
  gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, resources.buffer());
  gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
  readPointAttributes(gl, program);
  const view = new DataView(bytes.buffer, bytes.byteOffset, count * POINT_BYTES);
  return { array, count, gain: 1, view, isPaired: false };
}

function pair({ gl, resources, program }: CloudParts, blocks: Blocks, arrivals: Arrivals) {
  blocks.isPaired = true;
  const list = { view: blocks.view, count: blocks.count };
  const paired = pairSources(arrivals.cloud(), arrivals.centre(), list);
  if (!paired) return;
  gl.bindVertexArray(blocks.array);
  gl.bindBuffer(gl.ARRAY_BUFFER, resources.buffer());
  gl.bufferData(gl.ARRAY_BUFFER, paired, gl.STATIC_DRAW);
  const source = program.attribute("aSrc");
  gl.enableVertexAttribArray(source);
  gl.vertexAttribPointer(source, 3, gl.FLOAT, false, 0, 0);
}

export function createClouds(gl: Gl, resources: Resources, program: Program, stop: AbortSignal) {
  const parts = { gl, resources, program };
  const cell = new CellBuffer(gl, program, stop);
  const arrivals = createArrivals();
  let blocks: Blocks | null = null;

  const pairWhenReady = () => {
    if (blocks && !blocks.isPaired && arrivals.hasEnded() && cell.stored) {
      pair(parts, blocks, arrivals);
    }
  };

  return {
    nucleusCentre: (): Vec3 => arrivals.centre(),
    neuron: (): Cloud | null => {
      const array = cell.stored?.array;
      const count = arrivals.hasFailed() ? 0 : cell.count;
      return array ? { array, count, gain: cell.gain } : null;
    },
    blocks: (): Cloud | null => blocks,
    receiveBlocks: (file: CloudFile): void => {
      blocks = blocksFrom(parts, file);
      pairWhenReady();
    },
    receiveNeuron: (points: Points): void => {
      cell.receive(points);
      arrivals.take(points);
      pairWhenReady();
    },
  };
}

export type Clouds = ReturnType<typeof createClouds>;
