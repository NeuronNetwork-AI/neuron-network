import { useServices } from "../page/services.ts";
import type { ListState } from "./listState.ts";

const LOCAL_START = "npm run terminal -- --model smollm2-360m-instruct --keep-chain --operators";

type ListNoteProps = {
  readonly list: ListState;
  readonly onRetry: () => void;
};

function Unreachable({ onRetry }: Pick<ListNoteProps, "onRetry">) {
  const { server } = useServices();
  if (server.isLocal) {
    return (
      <>
        Nothing answers at 127.0.0.1:4174. Start it with <code>{LOCAL_START}</code>.
      </>
    );
  }
  return (
    <>
      {"The list didn't load. This page tries again every minute. "}
      <button type="button" className="again" onClick={onRetry}>
        Try again
      </button>
    </>
  );
}

function noteFor({ list, onRetry }: ListNoteProps) {
  switch (list.kind) {
    case "loading":
    case "retrying":
      return <span className="wait">Loading the list…</span>;
    case "not-collected":
      return "Reports aren't being collected right now.";
    case "unreachable":
      return <Unreachable onRetry={onRetry} />;
    case "listed":
      return null;
  }
}

export function ListNote(props: ListNoteProps) {
  return (
    <p
      className="panel__note"
      role="status"
      aria-live="polite"
      hidden={props.list.kind === "listed"}
    >
      {noteFor(props)}
    </p>
  );
}
