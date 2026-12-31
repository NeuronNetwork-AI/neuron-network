import type { ReactNode } from "react";
import { useAround } from "./surroundings.ts";

export type Fact = readonly [name: string, value: ReactNode];

type SummaryProps = {
  readonly facts?: readonly Fact[];
  readonly isBad?: boolean;
  readonly children: ReactNode;
};

function tone(isBad: boolean, onDevnet: boolean): string {
  if (isBad) return "summary is-bad";
  return onDevnet ? "summary is-solana" : "summary";
}

export function Summary({ facts = [], isBad = false, children }: SummaryProps) {
  const { onDevnet } = useAround();
  return (
    <div className={tone(isBad, onDevnet)}>
      <p className="summary__text">{children}</p>
      {facts.length > 0 && (
        <dl className="summary__facts">
          {facts.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
