import type { ReactNode } from "react";

type CastRowProps = {
  readonly name: string;
  readonly color: string;
  readonly state: string;
  readonly isSpeaking: boolean;
  readonly children: ReactNode;
};

export function CastRow({ name, color, state, isSpeaking, children }: CastRowProps) {
  return (
    <details className={isSpeaking ? "who is-speaking" : "who"}>
      <summary className="who__top">
        <span className={`who__name c-${color}`}>{name}</span>
        <span className="who__state">{state}</span>
      </summary>
      {children}
    </details>
  );
}
