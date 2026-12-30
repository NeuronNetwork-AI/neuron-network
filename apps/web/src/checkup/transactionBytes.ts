const LOW_BITS = 0x7f;
const MORE_FOLLOWS = 0x80;
const TOO_SHORT = "too short";

export class TransactionBytes {
  readonly #bytes: Uint8Array;
  #at = 0;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }

  take(count: number): Uint8Array {
    if (this.#at + count > this.#bytes.length) throw new Error(TOO_SHORT);
    const taken = this.#bytes.subarray(this.#at, this.#at + count);
    this.#at += count;
    return taken;
  }

  byte(): number {
    const value = this.#bytes[this.#at];
    if (value === undefined) throw new Error(TOO_SHORT);
    this.#at += 1;
    return value;
  }

  length(): number {
    let length = 0;
    for (let shift = 0; ; shift += 7) {
      const value = this.byte();
      length |= (value & LOW_BITS) << shift;
      if (!(value & MORE_FOLLOWS)) return length;
    }
  }

  isSpent(): boolean {
    return this.#at === this.#bytes.length;
  }
}
