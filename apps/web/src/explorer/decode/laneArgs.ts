import type { ByteReader } from "../bytes/reader.ts";
import { num, q16 } from "../format/numbers.ts";
import type { ReadArgs } from "./llmArgs.ts";
import { numeric, textFields } from "./value.ts";
import { pieces } from "./words.ts";

const NO_FEE_LIMIT = 0xffffffffffffffffn;
const count = (value: number) => `${num(value)} word pieces`;

function openSampling(temp: number, minP: number, seed: bigint): string {
  if (temp === 0) return "Greedy: always the likeliest next word";
  return `Temperature ${q16(temp)}, min-p ${q16(minP)}, seed ${seed}`;
}

function open(reader: ByteReader) {
  const [conversation, room] = [reader.u64(), reader.u32()];
  const [temp, minP, penalty, window] = [reader.u32(), reader.u32(), reader.u32(), reader.u32()];
  const less = `Recent words count ${q16(penalty)} times less (the last ${count(window)})`;
  const args = textFields({
    conversation_number: conversation.toString(),
    room: count(room),
    sampling: openSampling(temp, minP, reader.u64()),
    repetition: penalty > 65536 ? less : "No penalty",
  });
  return { args };
}

const ask: ReadArgs = (reader) => {
  const [longest, fee] = [reader.u32(), reader.u64()];
  const args = textFields({
    longest_answer: count(longest),
    most_it_pays: fee === NO_FEE_LIMIT ? "No limit set" : `${num(fee)} lamports`,
  });
  return { args };
};

const rewind: ReadArgs = (reader) => {
  const keep = reader.u32();
  const kept = keep === 0 ? "Nothing: it starts again" : `The first ${count(keep)}`;
  return { keep, args: textFields({ back_to: kept }) };
};

export const LANE_ARGS: ReadonlyMap<number, ReadArgs> = new Map(
  Object.entries<ReadArgs>({
    0: open,
    1: (reader) => {
      const prompt = pieces(reader, 4);
      return { prompt, args: textFields({ prompt_tokens: count(prompt.length) }) };
    },
    2: ask,
    4: rewind,
    5: (reader) => ({ args: [{ name: "lamports", value: numeric(reader.u64()) }] }),
  }).map(([tag, read]) => [Number(tag), read]),
);
