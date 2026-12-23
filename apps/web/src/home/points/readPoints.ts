import { siteFile } from "../environment.ts";
import type { LoadFile } from "../environment.ts";
import { POINT_BYTES } from "../gl/attributes.ts";
import { HEADER_BYTES } from "./neuronFile.ts";
import type { NeuronFile } from "./neuronFile.ts";

export type Reading = {
  readonly load: LoadFile;
  readonly file: NeuronFile;
  readonly halfPoints: number | null;
  readonly tell: () => void;
};

function rangeFor(at: number, halfPoints: number | null): RequestInit {
  if (!at && halfPoints === null) return {};
  const last = halfPoints === null ? "" : HEADER_BYTES + halfPoints * POINT_BYTES - 1;
  return { headers: { Range: `bytes=${at}-${last}` } };
}

async function readStream({ file, tell }: Reading, body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  while (!file.isHeaderRead || file.got < file.cell) {
    const { done, value } = await reader.read();
    if (done) break;
    file.take(value);
    tell();
  }
  reader.cancel().catch(() => undefined);
  if (file.got < file.cell) throw new Error("cut off");
}

export async function readPoints(reading: Reading, signal: AbortSignal): Promise<void> {
  const { file, halfPoints, load } = reading;
  const request = { ...rangeFor(file.at, halfPoints), signal };
  const response = await load(siteFile("brand/neuron-points.bin"), request);
  if (!response.ok) throw new Error(String(response.status));
  if (response.status === 200) file.restart();
  if (!response.body?.getReader) {
    file.take(new Uint8Array(await response.arrayBuffer()));
    return;
  }
  await readStream(reading, response.body);
}
