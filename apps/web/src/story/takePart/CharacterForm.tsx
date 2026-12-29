import { setTyped } from "./setTyped.ts";
import type { FormEvent } from "react";
import type { BarPartProps } from "./barProps.ts";
import { isFormShown, sendsIn } from "./barView.ts";
import { formWords } from "./barWords.ts";
import { CharacterSentence } from "./CharacterSentence.tsx";
import { saveCharacter } from "./saveCharacter.ts";

function nameTrouble(name: string, shortest: number): string | null {
  if (!name) return "Give your character a name first.";
  return name.length < shortest ? `That name is too short. Use ${shortest} letters or more.` : null;
}

function submit({ desk, state, refs }: BarPartProps, event: FormEvent): void {
  event.preventDefault();
  const input = refs.name.current;
  if (state.isSaving || !state.me || !state.choices || !input) return;
  const name = input.value.trim();
  const trouble = nameTrouble(name, state.choices.rules.nameMin);
  if (trouble) {
    input.focus();
    return desk.change({ trouble });
  }
  const sheet = { ...state.choices, name };
  const onSaved = () => setTyped(input, "");
  void saveCharacter(desk, { sheet, visit: sendsIn(state), onSaved });
}

export function CharacterForm(props: BarPartProps) {
  const { state } = props;
  const words = formWords(state);
  return (
    <form
      className="bar__part guest"
      hidden={!isFormShown(state)}
      noValidate
      onSubmit={(event) => submit(props, event)}
    >
      <p className="bar__lede">{words.lede}</p>
      <CharacterSentence {...props} send={words.send} />
      <p className="bar__hint" id="guest-hint">
        {words.hint}
      </p>
    </form>
  );
}
