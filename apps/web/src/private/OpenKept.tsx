import { useState } from "react";
import type { FormEvent } from "react";
import { openKept } from "./keptFile.ts";
import type { Kept } from "./keptFile.ts";
import { canBePassphrase, PassphraseField } from "./PassphraseField.tsx";
import { useAttempt } from "./useAttempt.ts";

export function OpenKept({ onOpen }: { readonly onOpen: (kept: Kept) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const { isTrying, problem, attempt } = useAttempt();
  const open = (event: FormEvent) => {
    event.preventDefault();
    if (file) void attempt(async () => onOpen(await openKept(file, passphrase)));
  };
  return (
    <details className="talk__save">
      <summary>Open a conversation you kept</summary>
      <form className="keep__form" onSubmit={open}>
        <label className="receipt__file">
          The locked file
          <input
            type="file"
            accept=".json,application/json"
            onChange={({ target }) => setFile(target.files?.[0] ?? null)}
          />
        </label>
        <PassphraseField
          id="open-passphrase"
          isNew={false}
          value={passphrase}
          onChange={setPassphrase}
        >
          Its passphrase
        </PassphraseField>
        <button
          type="submit"
          className="btn btn--small"
          disabled={isTrying || !file || !canBePassphrase(passphrase)}
        >
          Open it
        </button>
        {problem && <p role="alert">{problem}</p>}
      </form>
    </details>
  );
}
