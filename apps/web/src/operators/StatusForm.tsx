import { useState } from "react";
import type { FormEvent } from "react";
import { useServices } from "../page/services.ts";
import { trimmedField } from "./fieldValue.ts";
import { checkJoinStatus } from "./joinStatus.ts";

export function StatusForm() {
  const { server } = useServices();
  const [answer, setAnswer] = useState<string | null>(null);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const key = trimmedField(event.currentTarget, "key");
    setAnswer("Checking…");
    void checkJoinStatus(server, key).then(setAnswer);
  };
  return (
    <form className="status status--ask" onSubmit={submit}>
      <label htmlFor="status-key">Has your machine been let in?</label>
      <div className="status__row">
        <input
          id="status-key"
          name="key"
          type="text"
          placeholder="The machine's address"
          autoComplete="off"
          spellCheck={false}
          required
        />
        <button type="submit" className="btn btn--secondary">
          Check
        </button>
      </div>
      <p className="status__answer" role="status" hidden={answer === null}>
        {answer}
      </p>
    </form>
  );
}
