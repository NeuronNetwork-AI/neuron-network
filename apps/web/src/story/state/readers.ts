import type { Guest, ReaderSeed } from "../feed/events.ts";
import type { Reader } from "./storyState.ts";

export function listedReaders(
  readers: readonly Reader[],
  seeds: readonly ReaderSeed[],
): readonly Reader[] {
  const before = new Map(readers.map((reader) => [reader.wallet, reader]));
  return seeds.map((seed) => {
    const known = before.get(seed.wallet);
    const isSpeaking = Boolean(known?.isSpeaking && known.name === seed.name);
    return { ...seed, isSpeaking };
  });
}

type ReaderTurn = {
  readonly isSpeaking: boolean;
  readonly said: number | null;
};

export function afterReaderTurn(
  readers: readonly Reader[],
  guest: Guest,
  { isSpeaking, said }: ReaderTurn,
): readonly Reader[] {
  const found = readers.find(({ wallet, name }) => wallet === guest.wallet && name === guest.name);
  if (!found) return readers;
  const next = { ...found, isSpeaking, lines: said ?? found.lines };
  return readers.map((reader) => (reader === found ? next : reader));
}

function rank(reader: Reader): number {
  if (reader.isArriving) return 0;
  return reader.isPlaying ? 1 : 2;
}

export function shownOrder(readers: readonly Reader[]): readonly Reader[] {
  return readers.toSorted((left, right) => rank(left) - rank(right));
}
