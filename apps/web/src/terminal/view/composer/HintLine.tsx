import type { Desk } from "../../desk/Desk.ts";
import { tryAgain } from "../../desk/opening.ts";
import type { Hint } from "../../desk/state.ts";
import { usePart } from "../useDesk.ts";

function HintWords({ desk, hint }: { readonly desk: Desk; readonly hint: Hint }) {
  switch (hint.kind) {
    case "empty":
      return null;
    case "connecting":
    case "retrying":
      return <span className="wait">Connecting to the model…</span>;
    case "down":
      return (
        <>
          {"The terminal can't be reached right now. This page keeps trying. "}
          <button className="again" type="button" onClick={() => tryAgain(desk)}>
            Try again
          </button>
        </>
      );
    case "closed":
      return (
        <>
          {"The terminal isn't open right now. The "}
          <a href="/story/">live story</a> is still running.
        </>
      );
    case "said":
      return hint.text;
  }
}

const isError = (hint: Hint) => hint.kind === "down" || (hint.kind === "said" && hint.isError);

export function HintLine({ desk }: { readonly desk: Desk }) {
  const hint = usePart(desk, (state) => state.hint);
  return (
    <p
      className={isError(hint) ? "composer__hint is-error" : "composer__hint"}
      id="cli-hint"
      role="status"
      aria-live="polite"
    >
      <HintWords desk={desk} hint={hint} />
    </p>
  );
}
