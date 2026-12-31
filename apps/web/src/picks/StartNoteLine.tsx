import { shortAddress } from "../wallet/address.ts";
import { NoWalletText } from "./NoWalletText.tsx";
import { PanelNote } from "./PanelNote.tsx";
import type { StartNote } from "./picksState.ts";

type NoteProps = {
  readonly note: StartNote;
  readonly onTryAgain: () => void;
  readonly onDisconnect: () => void;
};

const UNTOLD: readonly StartNote["kind"][] = ["checking", "free", "picking", "choose"];

function NoteText({ note, onTryAgain, onDisconnect }: NoteProps) {
  switch (note.kind) {
    case "checking":
      return <span className="wait">Checking whether picks are open…</span>;
    case "getting":
      return <span className="wait">Getting ten lines…</span>;
    case "unanswered":
      return (
        <>
          The server didn&apos;t answer, so picks can&apos;t start yet.{" "}
          <button type="button" className="again" onClick={onTryAgain}>
            Try again
          </button>
        </>
      );
    case "closed":
      return "Picks aren't open right now. You can still watch the story being written.";
    case "free":
      return "Signing is free and moves no funds. Your picks and wallet address are public.";
    case "picking":
      return (
        <>
          Picking as {shortAddress(note.address)}.{" "}
          <button type="button" className="link" onClick={onDisconnect}>
            Disconnect
          </button>
        </>
      );
    case "choose":
      return "Choose the wallet to pick with.";
    case "no-wallet":
      return <NoWalletText />;
    case "told":
      return note.text;
  }
}

export function StartNoteLine(props: NoteProps) {
  return (
    <PanelNote isTold={!UNTOLD.includes(props.note.kind)}>
      <NoteText {...props} />
    </PanelNote>
  );
}
