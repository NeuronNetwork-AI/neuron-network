import fs from "node:fs";

const BYTE_PIECE = /^<0x([0-9A-F]{2})>$/;

export type TokenizerInfo = { bos: number; vocab: ArrayLike<number>[]; tok_pieces: ArrayLike<number>[]; tok_scores: number[] };

export class Tokenizer {
  readonly bos: number;
  readonly vocab: Buffer[];
  readonly pieces: Buffer[];
  readonly scores: number[];
  readonly index: Map<string, number>;

  constructor(info: TokenizerInfo) {
    this.bos = info.bos;
    this.vocab = info.vocab.map((b) => Buffer.from(b));
    this.pieces = info.tok_pieces.map((b) => Buffer.from(b));
    this.scores = info.tok_scores;
    this.index = new Map(this.pieces.map((p, i) => [p.toString("latin1"), i]));
  }

  static fromFile(file: string): Tokenizer {
    const bytes = fs.readFileSync(file);
    const pieces: number[][] = [];
    const scores: number[] = [];
    for (let at = 4; at + 8 <= bytes.length; ) {
      scores.push(bytes.readFloatLE(at));
      const len = bytes.readInt32LE(at + 4);
      if (len < 0 || at + 8 + len > bytes.length) throw new Error(`${file} is not a llama2.c tokenizer file`);
      pieces.push([...bytes.subarray(at + 8, at + 8 + len)]);
      at += 8 + len;
    }
    const vocab = pieces.map((p) => {
      const m = BYTE_PIECE.exec(Buffer.from(p).toString("latin1"));
      return m ? [parseInt(m[1]!, 16)] : p;
    });
    return new Tokenizer({ bos: 1, vocab, tok_pieces: pieces, tok_scores: scores });
  }

  lookup(buf: Buffer): number {
    const id = this.index.get(buf.toString("latin1"));
    return id === undefined ? -1 : id;
  }

  encode(text: string, bos = true): number[] {
    const tokens = bos ? [this.bos] : [];
    if (text.length) tokens.push(this.lookup(Buffer.from(" ")));
    for (const ch of text) {
      const bytes = Buffer.from(ch, "utf8");
      const id = this.lookup(bytes);
      if (id >= 0) tokens.push(id);
      else for (const b of bytes) tokens.push(b + 3);
    }
    for (;;) {
      let best = -Infinity;
      let bestId = -1;
      let bestAt = -1;
      for (let i = 0; i + 1 < tokens.length; i++) {
        const id = this.lookup(Buffer.concat([this.pieces[tokens[i]!]!, this.pieces[tokens[i + 1]!]!]));
        if (id >= 0 && this.scores[id]! > best) {
          best = this.scores[id]!;
          bestId = id;
          bestAt = i;
        }
      }
      if (bestAt < 0) break;
      tokens.splice(bestAt, 2, bestId);
    }
    return tokens;
  }

  piece(prev: number | undefined, tok: number): Buffer {
    const b = this.vocab[tok] || Buffer.alloc(0);
    return prev === this.bos && b[0] === 0x20 ? b.subarray(1) : b;
  }

  decode(tokens: readonly number[], prev: number | undefined = this.bos): string {
    const parts: Buffer[] = [];
    for (const t of tokens) {
      parts.push(this.piece(prev, t));
      prev = t;
    }
    return Buffer.concat(parts).toString("utf8");
  }
}
