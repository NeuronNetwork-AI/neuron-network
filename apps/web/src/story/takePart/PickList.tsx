import type { BarDesk } from "./BarDesk.ts";
import type { CharacterChoices, Picks } from "./barState.ts";

const LISTS = {
  trait: { id: "guest-trait", label: "What your character is like", list: "traits" },
  type: { id: "guest-type", label: "What your character is", list: "types" },
  love: { id: "guest-love", label: "What your character loves", list: "loves" },
} as const;

type PickListProps = {
  readonly desk: BarDesk;
  readonly choices: CharacterChoices | null;
  readonly pick: keyof Picks;
};

export function PickList({ desk, choices, pick }: PickListProps) {
  const { id, label, list } = LISTS[pick];
  const change = (value: string) => {
    if (choices) desk.change({ choices: { ...choices, [pick]: value } });
  };
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <select
        className="guest__pick"
        id={id}
        value={choices?.[pick] ?? ""}
        onChange={(event) => change(event.target.value)}
      >
        {choices?.rules[list].map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </>
  );
}
