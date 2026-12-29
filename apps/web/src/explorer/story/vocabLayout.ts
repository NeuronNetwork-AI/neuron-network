import { encodeBase58 } from "../../bytes/base58.ts";
import { viewOf } from "../bytes/encodings.ts";

const LARGEST_VOCAB = 1 << 20;
const LARGEST_LAYERS = 4096;

export type ModelConfig = {
  readonly dim: number;
  readonly hidden: number;
  readonly layers: number;
  readonly heads: number;
  readonly kvHeads: number;
  readonly vocab: number;
  readonly seq: number;
  readonly bos: number;
  readonly embCols: number;
};

export type ModelHead = {
  readonly config: ModelConfig;
  readonly blobLength: number;
  readonly blobStart: number;
  readonly partKeys: readonly string[];
};

function configAt(view: DataView, start: number): ModelConfig {
  const u = (offset: number) => view.getUint32(start + offset, true);
  return {
    dim: u(4),
    hidden: u(8),
    layers: u(12),
    heads: u(16),
    kvHeads: u(20),
    vocab: u(24),
    seq: u(28),
    bos: u(36),
    embCols: u(44),
  };
}

function isPlausible({ config, blobLength }: ModelHead): boolean {
  const { heads, vocab, layers } = config;
  return (
    heads > 0 && vocab > 0 && vocab <= LARGEST_VOCAB && layers <= LARGEST_LAYERS && blobLength > 0
  );
}

export function parseModelHead(head: Uint8Array): ModelHead | null {
  if (head.length < 16) return null;
  const view = viewOf(head);
  const parts = Math.max(1, view.getUint32(12, true));
  const blobStart = 96 + 32 * (parts - 1);
  if (head.length < blobStart + 48) return null;
  const partKeys = Array.from({ length: parts - 1 }, (_, i) =>
    encodeBase58(head.subarray(96 + 32 * i, 128 + 32 * i)),
  );
  const config = configAt(view, blobStart);
  const parsed = { config, blobLength: view.getUint32(8, true), blobStart, partKeys };
  return isPlausible(parsed) ? parsed : null;
}

function createBlob() {
  let cursor = 0;
  const take = (length: number) => {
    const at = cursor;
    cursor = Math.ceil((at + length) / 8) * 8;
    return at;
  };
  const matrix = (rows: number, columns: number) => {
    take(rows * columns);
    take(columns * 4);
    take(columns * 4);
  };
  const skipTo = (at: number) => void (cursor = at);
  return { take, matrix, skipTo, end: () => cursor };
}

function layerStride({ dim, hidden, heads, kvHeads }: ModelConfig): number {
  const blob = createBlob();
  const keys = kvHeads * (dim / heads);
  blob.take(dim * 4);
  blob.matrix(dim, dim);
  blob.matrix(dim, keys);
  blob.matrix(dim, keys);
  blob.matrix(dim, dim);
  blob.take(dim * 4);
  blob.matrix(dim, hidden);
  blob.matrix(dim, hidden);
  blob.matrix(hidden, dim);
  return blob.end();
}

export function vocabRegion(config: ModelConfig): { offset: number; piecesAt: number } {
  const { dim, layers, heads, vocab, seq, embCols } = config;
  const blob = createBlob();
  blob.skipTo(64);
  const columns = embCols || vocab;
  blob.take(layerStride(config) * layers);
  blob.take(dim * 4);
  for (let block = 0; block * columns < vocab; block++) {
    blob.matrix(dim, Math.min(columns, vocab - block * columns));
  }
  blob.take(seq * (dim / heads / 2) * 8);
  const offset = blob.take((vocab + 1) * 4);
  return { offset, piecesAt: blob.end() - offset };
}
