import { Fragment } from "react";
import type { Note } from "../../conversation/entry.ts";
import { COMMANDS } from "../../composer/commands.ts";
import { ExplorerLink } from "../explorer.tsx";

function Help() {
  return (
    <>
      <p>{"Anything you type that doesn't start with / goes to the model. The commands:"}</p>
      <dl className="help">
        {COMMANDS.map(({ command, what }) => (
          <Fragment key={command}>
            <dt>{command}</dt>
            <dd>{what}</dd>
          </Fragment>
        ))}
      </dl>
    </>
  );
}

export function NoteWords({ note }: { readonly note: Note }) {
  switch (note.kind) {
    case "text":
      return note.text;
    case "help":
      return <Help />;
    case "session":
      return (
        <>
          {"This conversation is in session "}
          <ExplorerLink hash={`address/${note.session}`} id={note.session} />
          {" on Neuron Network. Every transaction of every reply in it is listed there."}
        </>
      );
    case "unknown-command":
      return (
        <>
          {`There's no command called ${note.command}. Type `}
          <kbd>/help</kbd>
          {" for the list."}
        </>
      );
    case "bringing":
      return <span className="wait">Bringing back your conversation…</span>;
    case "not-brought":
      return "Your last conversation didn't load. It may have ended.";
  }
}
