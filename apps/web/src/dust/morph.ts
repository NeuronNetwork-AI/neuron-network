export const HELD = "held";

export type Morph<Item> = {
  readonly from: Item | typeof HELD;
  readonly to: Item;
  readonly mix: number;
};

const MORPH_SECONDS = 0.9;
const SECONDS_FROM_HELD = 0.6;

export const resting = <Item>(item: Item): Morph<Item> => ({ from: item, to: item, mix: 1 });

export const isUnderway = ({ mix }: Morph<unknown>): boolean => mix > 0 && mix < 1;

export function headFor<Item>(morph: Morph<Item>, next: Item): Morph<Item> {
  if (next === morph.to) return morph;
  if (isUnderway(morph)) return { from: HELD, to: next, mix: 0 };
  const hasBegun = morph.mix > 0;
  if (!hasBegun && next === morph.from) return resting(next);
  return { from: hasBegun ? morph.to : morph.from, to: next, mix: 0 };
}

export function advanceMorph<Item>(morph: Morph<Item>, seconds: number): Morph<Item> {
  if (morph.mix >= 1) return morph;
  const long = morph.from === HELD ? SECONDS_FROM_HELD : MORPH_SECONDS;
  return { ...morph, mix: Math.min(1, morph.mix + seconds / long) };
}
