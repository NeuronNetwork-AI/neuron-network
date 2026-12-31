import type { ReactNode } from "react";

type ChooserProps = {
  readonly id: string;
  readonly value: string;
  readonly onChoose: (value: string) => void;
  readonly children: ReactNode;
};

export function Chooser({ id, value, onChoose, children }: ChooserProps) {
  return (
    <span className="chooser">
      <select id={id} value={value} onChange={(event) => onChoose(event.target.value)}>
        {children}
      </select>
    </span>
  );
}
