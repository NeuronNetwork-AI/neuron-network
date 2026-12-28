import type { ReactNode } from "react";
import type { Watcher } from "../../page/usePlace.ts";

type StageProps = {
  readonly stage: {
    readonly id: string;
    readonly title: string;
    readonly note: string;
    readonly state: "done" | "now" | "next";
  };
  readonly watcher: Watcher | undefined;
  readonly children: ReactNode;
};

export function Stage({ stage: { id, title, note, state }, watcher, children }: StageProps) {
  return (
    <section className={`rm__stage is-${state}`} aria-labelledby={id} ref={watcher}>
      <div className="rm__stagehead">
        <h2 id={id}>{title}</h2>
        <p className="caption">{note}</p>
      </div>
      {children}
    </section>
  );
}
