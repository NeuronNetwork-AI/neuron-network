import { setTyped } from "./setTyped.ts";
import type { FormEvent } from "react";
import { nameOf } from "../state/cast.ts";
import { restAskNote } from "./askNotes.ts";
import { askQuestion } from "./askQuestion.ts";
import type { BarPartProps } from "./barProps.ts";
import { isAskShown } from "./barView.ts";
import { askWords, voiceAsked } from "./askWords.ts";

export function AskForm({ desk, state, refs }: BarPartProps) {
  const voices = desk.cast() ?? [];
  const to = voiceAsked(voices, state.askTo);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = refs.question.current;
    if (!input) return;
    const text = input.value.trim();
    if (!text) input.focus();
    void askQuestion(desk, { to, text, onSent: () => setTyped(input, "") });
  };
  const choose = (next: string) => {
    desk.change({ askTo: next });
    restAskNote(desk);
  };
  return (
    <form className="bar__part ask" hidden={!isAskShown(state)} noValidate onSubmit={submit}>
      <p className="bar__lede">
        Ask Lily, Ben, Max or the narrator a question, and they answer on their next turn.
      </p>
      <div className="bar__row">
        <label className="sr-only" htmlFor="ask-to">
          Who the question is for
        </label>
        <select
          className="ask__to"
          id="ask-to"
          value={to}
          onChange={(event) => choose(event.target.value)}
        >
          {state.asks &&
            voices.map(({ id }) => (
              <option key={id} value={id}>
                {id === "narrator" ? "The narrator" : nameOf(voices, id)}
              </option>
            ))}
        </select>
        <label className="sr-only" htmlFor="ask-text">
          Your question
        </label>
        <input
          className="ask__text"
          id="ask-text"
          ref={refs.question}
          type="text"
          autoComplete="off"
          enterKeyHint="send"
          {...askWords(state.asks, voices, to)}
        />
        <button
          type="submit"
          className="btn btn--primary btn--small ask__send"
          disabled={state.isSending || state.questionId !== null}
        >
          Sign and ask
        </button>
      </div>
    </form>
  );
}
