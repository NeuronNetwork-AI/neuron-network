import { setTyped } from "./setTyped.ts";
import type { BarPartProps } from "./barProps.ts";
import { PickList } from "./PickList.tsx";

const DEFAULT_NAME_MAX = 12;

export function CharacterSentence({ desk, state, refs, send }: BarPartProps & { send: string }) {
  const cancel = () => {
    setTyped(refs.name.current, "");
    desk.change({ isEditing: false, trouble: "" });
  };
  return (
    <div className="bar__row">
      <label className="sr-only" htmlFor="guest-name">
        Your character&apos;s name
      </label>
      <input
        className="guest__name"
        id="guest-name"
        ref={refs.name}
        type="text"
        maxLength={state.guests?.nameMax ?? DEFAULT_NAME_MAX}
        placeholder="Name"
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        enterKeyHint="done"
        aria-describedby="guest-hint"
      />
      <span className="guest__word">is a</span>
      <PickList desk={desk} choices={state.choices} pick="trait" />
      <PickList desk={desk} choices={state.choices} pick="type" />
      <span className="guest__word">who loves</span>
      <PickList desk={desk} choices={state.choices} pick="love" />
      <span className="guest__go">
        <button
          type="submit"
          className="btn btn--primary btn--small guest__send"
          disabled={state.isSaving}
        >
          {send}
        </button>
        <button type="button" className="bar__link" hidden={!state.isEditing} onClick={cancel}>
          Cancel
        </button>
      </span>
    </div>
  );
}
