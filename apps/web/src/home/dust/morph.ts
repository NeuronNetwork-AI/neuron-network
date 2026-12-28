export type Morph<Item> = {
  readonly from: Item;
  readonly to: Item;
  readonly waiting: Item | null;
  readonly mix: number;
};

const MORPH_SECONDS = 2.6;
const HURRY = 3;

export const resting = <Item>(item: Item): Morph<Item> => ({
  from: item,
  to: item,
  waiting: null,
  mix: 1,
});

export function headFor<Item>(morph: Morph<Item>, next: Item): Morph<Item> {
  if (morph.mix < 1) return { ...morph, waiting: next === morph.to ? null : next };
  if (next === morph.to) return morph;
  return { from: morph.to, to: next, waiting: null, mix: 0 };
}

export function advanceMorph<Item>(morph: Morph<Item>, seconds: number): Morph<Item> {
  if (morph.mix >= 1) return morph;
  const pace = morph.waiting ? HURRY : 1;
  const mix = Math.min(1, morph.mix + (seconds * pace) / MORPH_SECONDS);
  if (mix < 1 || !morph.waiting) return { ...morph, mix };
  return headFor({ ...morph, waiting: null, mix }, morph.waiting);
}
