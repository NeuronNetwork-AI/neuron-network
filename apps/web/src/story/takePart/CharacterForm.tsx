import { setTyped } from "./setTyped.ts";
import type { FormEvent } from "react";
import type { BarPartProps } from "./barProps.ts";
import { isFormShown, sendsIn } from "./barView.ts";
import { formWords } from "./barWords.ts";
import { CharacterSentence } from "./CharacterSentence.tsx";
import { saveCharacter } from "./saveCharacter.ts";

const NAME_FIRST = "Give your character a name first.";

function submit({ desk, state, refs }: BarPartProps, event: FormEvent): void {
  event.preventDefault();
  const input = refs.name.current;
  if (state.isSaving || !state.me || !state.choices || !input) return;
  const name = input.value.trim();
  if (!name) {
    input.focus();
    return desk.change({ trouble: NAME_FIRST });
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
