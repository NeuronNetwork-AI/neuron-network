import type { ByteReader } from "../bytes/reader.ts";
import { num, plural, q16 } from "../format/numbers.ts";
import { textFields } from "./value.ts";
import type { Decoded } from "./instructionShape.ts";
import { pieces } from "./words.ts";

export type Args = Partial<Pick<Decoded, "args" | "prompt" | "keep">>;
export type ReadArgs = (reader: ByteReader) => Args;

const GREEDY = "Greedy: always the likeliest next word";
const count = (value: number) => `${num(value)} word pieces`;

type Draw = { readonly temp: number; readonly minP: number; readonly seed: bigint };

function sampling({ temp, minP, seed }: Draw): string {
  return temp === 0 ? GREEDY : `Temperature ${q16(temp)}, min-p ${q16(minP)}, seed ${seed}`;
}

const startSession: ReadArgs = (reader) => {
  const longest = reader.u16();
  const draw = { temp: reader.u32(), minP: reader.u32(), seed: reader.u64() };
  const prompt = pieces(reader, 2);
  const args = textFields({
    max_length: count(longest),
    sampling: sampling(draw),
    prompt_tokens: count(prompt.length),
  });
  return { prompt, args };
};

const append: ReadArgs = (reader) => {
  const limit = reader.u16();
  const prompt = pieces(reader, 2);
  const args = textFields({ turn_limit: count(limit), prompt_tokens: count(prompt.length) });
  return { prompt, args };
};

function repetition(penalty: number, window: number): string {
  if (penalty <= 65536) return "No penalty";
  return `Recent words count ${q16(penalty)} times less (the last ${count(window)})`;
}

const startSessionWith: ReadArgs = (reader) => {
  const [longest, layers, limit] = [reader.u16(), reader.u16(), reader.u16()];
  const draw = { temp: reader.u32(), minP: reader.u32(), seed: reader.u64() };
  const [penalty, window] = [reader.u32(), reader.u16()];
  const prompt = pieces(reader, 2);
  const args = textFields({
    max_length: count(longest),
    memory: `In parts of ${plural(layers, "layer")}`,
    turn_limit: count(limit),
    sampling: sampling(draw),
    repetition: repetition(penalty, window),
    prompt_tokens: count(prompt.length),
  });
  return { prompt, args };
};

const step: ReadArgs = (reader) => {
  const [units, budget] = [reader.u16(), reader.u32()];
  const args = textFields({
    max_units: units === 0xffff ? "As many as fit" : num(units),
    budget: budget === 0 ? "Default" : num(budget),
  });
  return { args };
};

export const LLM_ARGS: ReadonlyMap<number, ReadArgs> = new Map(
  Object.entries<ReadArgs>({
    0: (reader) => ({ args: textFields({ size: `${num(reader.u32())} bytes` }) }),
    1: (reader) => {
      const offset = num(reader.u32());
      return { args: textFields({ offset, length: `${num(reader.left)} bytes` }) };
    },
    3: startSession,
    4: step,
    8: append,
    9: startSessionWith,
    10: (reader) => ({ args: textFields({ back_to: `The first ${count(reader.u32())}` }) }),
  }).map(([tag, read]) => [Number(tag), read]),
);
