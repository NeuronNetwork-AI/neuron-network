import type { ReactNode } from "react";

type PanelNoteProps = {
  readonly isTold?: boolean;
  readonly children?: ReactNode;
};

export function PanelNote({ isTold = false, children }: PanelNoteProps) {
  return (
    <p className={isTold ? "panel__note is-told" : "panel__note"} role="status" aria-live="polite">
      {children}
    </p>
  );
}
