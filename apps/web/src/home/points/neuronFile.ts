import { POINT_BYTES } from "../gl/attributes.ts";

export const HEADER_BYTES = 8;
const MAGIC = 0x4e524e32;

export type PointsState = {
  readonly total: number;
  readonly cell: number;
  readonly got: number;
  readonly bytes: Uint8Array<ArrayBuffer>;
};

export class NeuronFile {
  total: number;
  cell: number;
  got = 0;
  bytes: Uint8Array<ArrayBuffer>;
  at = 0;
  isHeaderRead = false;
  readonly #head = new Uint8Array(HEADER_BYTES);
  readonly #halfOnly: number | null;

  constructor(expected: number, halfOnly: number | null) {
    this.#halfOnly = halfOnly;
    this.total = expected;
    this.cell = halfOnly ?? expected;
    this.bytes = new Uint8Array(this.cell * POINT_BYTES);
  }

  restart(): void {
    this.at = 0;
  }

  take(chunk: Uint8Array): void {
    let read = 0;
    while (this.at < HEADER_BYTES && read < chunk.length)
      this.#head[this.at++] = chunk[read++] ?? 0;
    if (this.at < HEADER_BYTES) return;
    if (!this.isHeaderRead) this.#readHeader();
    const part = chunk.subarray(read, read + this.bytes.length - (this.at - HEADER_BYTES));
    this.bytes.set(part, this.at - HEADER_BYTES);
    this.at += part.length;
    this.got = Math.floor((this.at - HEADER_BYTES) / POINT_BYTES);
  }

  #readHeader(): void {
    const view = new DataView(this.#head.buffer);
    if (view.getUint32(0, false) !== MAGIC) throw new Error("not a neuron file");
    this.isHeaderRead = true;
    this.total = view.getUint32(4, true);
    const half = this.#halfOnly;
    const cell = half === null ? this.total : Math.min(half, Math.floor(this.total / 2));
    if (cell === this.cell) return;
    this.cell = cell;
    this.bytes = new Uint8Array(cell * POINT_BYTES);
  }
}
