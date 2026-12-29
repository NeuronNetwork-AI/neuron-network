import { countVisit } from "../../wallet/countVisit.ts";
import type { BarProps } from "./barProps.ts";
import { shownNote } from "./barView.ts";
import type { NotePart } from "./note.ts";

const OUTSIDE = /^https?:/;

function Part({ part }: { readonly part: NotePart }) {
  if (typeof part === "string") return part;
  const isOutside = OUTSIDE.test(part.href);
  return (
    <a
      href={part.href}
      target={isOutside ? "_blank" : undefined}
      rel={isOutside ? "noopener" : undefined}
      onClick={part.isShare ? () => countVisit("share") : undefined}
    >
      {part.text}
    </a>
  );
}

export function BarNote({ desk, state }: BarProps) {
  const origin = state.me ? desk.server.address || location.origin : "";
  const { parts, isTold } = shownNote(state, origin);
  return (
    <p className={isTold ? "bar__note is-told" : "bar__note"} role="status" aria-live="polite">
      {parts.map((part, index) => (
        <Part key={index} part={part} />
      ))}
    </p>
  );
}
