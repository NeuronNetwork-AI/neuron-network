import { Stale } from "./errors.ts";

export type StillWanted = () => void;

export type Generation = {
  readonly advance: () => StillWanted;
  readonly current: () => StillWanted;
};

export function createGeneration(): Generation {
  let generation = 0;
  const current = () => {
    const mine = generation;
    return () => {
      if (mine !== generation) throw new Stale();
    };
  };
  const advance = () => {
    generation += 1;
    return current();
  };
  return { advance, current };
}
