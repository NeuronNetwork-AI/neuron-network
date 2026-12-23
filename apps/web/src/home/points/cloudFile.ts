import { POINT_BYTES } from "../gl/attributes.ts";
import { HEADER_BYTES } from "./neuronFile.ts";

export type CloudFile = {
  readonly count: number;
  readonly bytes: Uint8Array<ArrayBuffer>;
};

export function parseCloud(buffer: ArrayBuffer): CloudFile | null {
  if (buffer.byteLength < HEADER_BYTES) return null;
  const count = new DataView(buffer).getUint32(4, true);
  if (HEADER_BYTES + count * POINT_BYTES > buffer.byteLength) return null;
  return { count, bytes: new Uint8Array(buffer, HEADER_BYTES, count * POINT_BYTES) };
}
