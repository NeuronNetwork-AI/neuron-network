import { num } from "../format/numbers.ts";
import type { Vocab } from "../story/loadVocab.ts";

export type GlossaryFacts = {
  readonly layers: string;
  readonly vocab: string;
  readonly size: string;
};

export function glossaryFacts({ config, size }: Vocab): GlossaryFacts {
  return {
    layers: `all ${num(config.layers)} of the model's layers`,
    vocab: `a vocabulary of ${num(config.vocab)}`,
    size: `${num(size)} bytes of weights`,
  };
}
