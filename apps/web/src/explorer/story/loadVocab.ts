import { viewOf } from "../bytes/encodings.ts";
import type { Rpc } from "../rpc/client.ts";
import { accountData, parseHeads } from "../rpc/parseAccount.ts";
import { valueOf } from "../rpc/shapes.ts";
import { parseModelHead, vocabRegion } from "./vocabLayout.ts";
import type { ModelConfig, ModelHead } from "./vocabLayout.ts";

export const HEAD_SLICE = {
  encoding: "base64",
  dataSlice: { offset: 0, length: 96 + 32 * 63 + 64 },
} as const;

export type Vocab = {
  readonly config: ModelConfig;
  readonly pieces: readonly Uint8Array[];
  readonly size: number;
};

export type Vocabs = Map<string, Vocab>;
export type VocabSource = { readonly rpc: Rpc; readonly vocabs: Vocabs };

export class UnreadableModel extends Error {
  constructor() {
    super("can't read this model");
  }
}

async function accountBytes(rpc: Rpc, address: string, slice: object): Promise<Uint8Array> {
  const data = accountData(valueOf(await rpc.call("getAccountInfo", [address, slice])));
  if (!data) throw new UnreadableModel();
  return data;
}

type Place = { readonly address: string; readonly offset: number };

async function holderOf(rpc: Rpc, model: string, head: ModelHead, vocabOffset: number) {
  let place: Place = { address: model, offset: head.blobStart + vocabOffset };
  if (head.partKeys.length === 0) return place;
  const slice = { encoding: "base64", dataSlice: { offset: 0, length: 48 } };
  const parts = parseHeads(await rpc.call("getMultipleAccounts", [head.partKeys, slice]));
  parts?.forEach((part, i) => {
    const address = head.partKeys[i];
    if (!part || part.length < 12 || address === undefined) return;
    const start = viewOf(part).getUint32(8, true);
    if (start <= vocabOffset) place = { address, offset: 48 + vocabOffset - start };
  });
  return place;
}

function piecesIn(tail: Uint8Array, vocab: number, piecesAt: number): Uint8Array[] {
  if (tail.length < (vocab + 1) * 4) throw new UnreadableModel();
  const view = viewOf(tail);
  const offset = (i: number) => piecesAt + view.getUint32(i * 4, true);
  const goesBack = (i: number) => offset(i) > offset(i + 1);
  const isOutOfOrder = Array.from({ length: vocab }, (_, i) => i).some(goesBack);
  if (isOutOfOrder || offset(vocab) > tail.length) throw new UnreadableModel();
  return Array.from({ length: vocab }, (_, i) => tail.slice(offset(i), offset(i + 1)));
}

export async function loadVocab(
  { rpc, vocabs }: VocabSource,
  model: string,
  headBytes?: Uint8Array,
): Promise<Vocab> {
  const cached = vocabs.get(model);
  if (cached) return cached;
  const head = parseModelHead(headBytes ?? (await accountBytes(rpc, model, HEAD_SLICE)));
  if (!head) throw new UnreadableModel();
  const region = vocabRegion(head.config);
  const length = head.blobLength - region.offset;
  if (!(length > 0)) throw new UnreadableModel();
  const { address, offset } = await holderOf(rpc, model, head, region.offset);
  const slice = { encoding: "base64", dataSlice: { offset, length } };
  const tail = await accountBytes(rpc, address, slice);
  const pieces = piecesIn(tail, head.config.vocab, region.piecesAt);
  const vocab = { config: head.config, pieces, size: head.blobLength };
  vocabs.set(model, vocab);
  return vocab;
}
