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

type ReadersByTurn = {
  readonly onStage: readonly Reader[];
  readonly waiting: readonly Reader[];
};

export function byTurn(readers: readonly Reader[]): ReadersByTurn {
  const arriving = readers.filter((reader) => reader.isArriving);
  const others = readers.filter((reader) => !reader.isArriving);
  return {
    onStage: [...arriving, ...others.filter((reader) => reader.isPlaying)],
    waiting: others.filter((reader) => !reader.isPlaying),
  };
}
