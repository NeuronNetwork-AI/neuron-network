import { useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";

const LONGEST_TEXT = 4000;

type QuestionBoxProps = {
  readonly isAsking: boolean;
  readonly onAsk: (text: string) => void;
  readonly onStop: () => void;
};

export function QuestionBox({ isAsking, onAsk, onStop }: QuestionBoxProps) {
  const [text, setText] = useState("");
  const canAsk = !isAsking && text.trim() !== "";
  const send = (event?: FormEvent) => {
    event?.preventDefault();
    if (!canAsk) return;
    onAsk(text.trim());
    setText("");
  };
  const press = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const isSending = event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing;
    if (!isSending) return;
    event.preventDefault();
    send();
  };
  return (
    <form className="talk__form" onSubmit={send}>
      <label className="sr-only" htmlFor="private-question">
        Your question
      </label>
      <textarea
        id="private-question"
        className="talk__box"
        rows={3}
        maxLength={LONGEST_TEXT}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="send"
        placeholder="Ask the model"
        value={text}
        onChange={({ target }) => setText(target.value)}
        onKeyDown={press}
      />
      {isAsking ? (
        <button type="button" className="btn" onClick={onStop}>
          Stop
        </button>
      ) : (
        <button type="submit" className="btn btn--primary" disabled={!canAsk}>
          Lock and ask
        </button>
      )}
    </form>
  );
}
