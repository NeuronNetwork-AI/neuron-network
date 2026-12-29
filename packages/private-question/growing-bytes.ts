import type { Bytes } from "./bytes.ts";

const SMALLEST = 1024;

export class GrowingBytes {
  #room: Bytes = new Uint8Array(SMALLEST);
  #length = 0;

  get length(): number {
    return this.#length;
  }

  append(bytes: Uint8Array): void {
    const length = this.#length + bytes.length;
    if (length > this.#room.length) this.#grow(length);
    this.#room.set(bytes, this.#length);
    this.#length = length;
  }

  between(from: number, to: number): Bytes {
    return this.#room.subarray(from, Math.min(to, this.#length));
  }

  copy(): Bytes {
    return this.#room.slice(0, this.#length);
  }

  #grow(length: number): void {
    const room = new Uint8Array(Math.max(length, 2 * this.#room.length));
    room.set(this.between(0, this.#length));
    this.#room = room;
  }
}
