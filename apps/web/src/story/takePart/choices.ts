import type { GuestRules } from "../feed/events.ts";
import type { CharacterChoices } from "./barState.ts";

export function chosenAtRandom(rules: GuestRules, random: () => number): CharacterChoices {
  const oneOf = (list: readonly string[]) => list[Math.floor(random() * list.length)] ?? "";
  return {
    rules,
    trait: oneOf(rules.traits),
    type: oneOf(rules.types),
    love: oneOf(rules.loves),
  };
}
