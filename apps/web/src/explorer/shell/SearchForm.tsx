import { useRef } from "react";
import type { FormEvent } from "react";
import type { Actions } from "../session/actions.ts";

export function SearchForm({ actions }: { readonly actions: Actions }) {
  const input = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    actions.search(input.current?.value ?? "");
  };
  return (
    <form className="search" role="search" onSubmit={submit}>
      <label className="sr-only" htmlFor="q">
        Search by block number, transaction or address
      </label>
      <input
        id="q"
        name="q"
        type="search"
        placeholder="Block number, transaction or address (a pasted explorer link works too)"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="search"
        ref={input}
      />
      <button className="btn btn--primary" type="submit">
        Search
      </button>
    </form>
  );
}
