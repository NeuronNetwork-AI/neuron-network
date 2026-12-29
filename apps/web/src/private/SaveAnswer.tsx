import type { Answered } from "../../../../packages/private-question/ask/index.ts";
import { saveAnswer } from "./saveAnswer.ts";

export function SaveAnswer({ answered }: { readonly answered: Answered }) {
  return (
    <details className="talk__save">
      <summary>Save this answer</summary>
      <p>
        With the words, the file shows the whole conversation up to here to anyone who gets it, and
        you can&apos;t take that back. The receipt alone shows none of it.
      </p>
      <div className="talk__choices">
        <button
          type="button"
          className="btn btn--small"
          onClick={() => void saveAnswer(answered, "with-words")}
        >
          Save with the words
        </button>
        <button
          type="button"
          className="btn btn--small"
          onClick={() => void saveAnswer(answered, "receipt-alone")}
        >
          Save the receipt alone
        </button>
        <a href="/private/receipt/">Check a saved file</a>
      </div>
    </details>
  );
}
