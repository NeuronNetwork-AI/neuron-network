import { setTyped } from "./setTyped.ts";
import type { BarPartProps } from "./barProps.ts";
import { canChange, characterOf, isMineShown } from "./barView.ts";
import { mineButton } from "./barWords.ts";
import { saveCharacter } from "./saveCharacter.ts";

function change({ desk, state, refs }: BarPartProps): void {
  const character = characterOf(state);
  if (!character || !state.guests) return;
  const { name, trait, type, love } = character;
  const choices = { rules: state.guests, trait, type, love };
  desk.change({ isEditing: true, trouble: "", choices });
  setTyped(refs.name.current, name);
  desk.requestFocus();
}

function sendIn({ desk, state, refs }: BarPartProps): void {
  const sheet = characterOf(state);
  const onSaved = () => setTyped(refs.name.current, "");
  if (sheet) void saveCharacter(desk, { sheet, visit: true, onSaved });
}

export function MinePanel(props: BarPartProps) {
  const { state, refs } = props;
  const character = characterOf(state);
  const button = mineButton(state);
  return (
    <div className="bar__part" hidden={!isMineShown(state)}>
      <div className="bar__row">
        <p className="bar__lede bar__who">
          {character && (
            <>
              <b>{character.name}</b>
              {` is ${character.about}.`}
            </>
          )}
        </p>
        <button
          type="button"
          className="bar__link"
          aria-label="Change your character"
          hidden={!canChange(state)}
          onClick={() => change(props)}
        >
          Change
        </button>
        <button
          type="button"
          className="btn btn--primary btn--small bar__send"
          ref={refs.send}
          disabled={button.isDisabled}
          onClick={() => sendIn(props)}
        >
          {button.label}
        </button>
      </div>
    </div>
  );
}
