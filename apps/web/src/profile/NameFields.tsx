import type { NameForm } from "./useNameForm.ts";

const NICKNAME = "nickname";

export function NameFields({ form }: { readonly form: NameForm }) {
  const { box, note, isSaving, canRename, submit, showHelp } = form;
  return (
    <form className="namer" hidden={!canRename} noValidate onSubmit={submit}>
      <label className="hud" htmlFor="display">
        Display name
      </label>
      <div className="panel__row">
        <input
          className="namer__in"
          id="display"
          ref={box}
          type="text"
          maxLength={20}
          autoComplete={NICKNAME}
          spellCheck={false}
          placeholder="A name for your profile"
          aria-describedby="namer-note"
          onInput={showHelp}
        />
        <button type="submit" className="btn btn--secondary btn--small" disabled={isSaving}>
          Save name
        </button>
      </div>
      <p
        className={note.isTold ? "panel__note is-told" : "panel__note"}
        id="namer-note"
        role="status"
        aria-live="polite"
      >
        {note.text}
      </p>
    </form>
  );
}
