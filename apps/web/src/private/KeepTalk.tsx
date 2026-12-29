import { useState } from "react";
import type { FormEvent } from "react";
import type { Answered } from "../../../../packages/private-question/ask/index.ts";
import { saveConversation } from "./keptFile.ts";
import { canBePassphrase, PassphraseField } from "./PassphraseField.tsx";
import { useAttempt } from "./useAttempt.ts";

export function KeepTalk({ answers }: { readonly answers: readonly Answered[] }) {
  const [passphrase, setPassphrase] = useState("");
  const { isTrying, problem, attempt } = useAttempt();
  const save = (event: FormEvent) => {
    event.preventDefault();
    void attempt(async () => {
      await saveConversation(answers, passphrase);
      setPassphrase("");
    });
  };
  return (
    <details className="talk__save">
      <summary>Keep this conversation</summary>
      <p>
        You get one file, locked with a passphrase you choose. Open it here later, on any device, to
        read it or go on. Without the passphrase nobody can open it, and we can&apos;t either.
      </p>
      <form className="keep__form" onSubmit={save}>
        <PassphraseField id="keep-passphrase" isNew value={passphrase} onChange={setPassphrase}>
          A passphrase, 12 characters or more
        </PassphraseField>
        <button
          type="submit"
          className="btn btn--small"
          disabled={isTrying || !canBePassphrase(passphrase)}
        >
          Save it locked
        </button>
        {problem && <p role="alert">{problem}</p>}
      </form>
    </details>
  );
}
