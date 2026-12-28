import type { ReactNode } from "react";

type StageProps = {
  readonly stage: {
    readonly id: string;
    readonly title: string;
    readonly note: string;
    readonly state: "done" | "now" | "next";
  };
  readonly children: ReactNode;
};

export function Stage({ stage: { id, title, note, state }, children }: StageProps) {
  return (
    <section className={`rm__stage is-${state}`} aria-labelledby={id}>
      <div className="rm__stagehead">
        <h2 id={id}>{title}</h2>
        <p className="caption">{note}</p>
      </div>
      {children}
    </section>
  );
}
