import type { ReactNode } from "react";

type SectionProps = {
  readonly id: string;
  readonly title: string;
  readonly desc?: ReactNode;
  readonly more?: ReactNode;
  readonly children: ReactNode;
};

export function Section({ id, title, desc, more, children }: SectionProps) {
  return (
    <section className="ex-section" aria-labelledby={id}>
      <div className="ex-section__head">
        <div>
          <h2 id={id}>{title}</h2>
          {desc && <p>{desc}</p>}
        </div>
        {more}
      </div>
      {children}
    </section>
  );
}

export function Panel({ children }: { readonly children: ReactNode }) {
  return <div className="panel">{children}</div>;
}

type FoldedProps = {
  readonly title: string;
  readonly count?: number;
  readonly children: ReactNode;
};

export function Folded({ title, count, children }: FoldedProps) {
  return (
    <details className="panel">
      <summary>
        {title}
        {count !== undefined && (
          <>
            {" "}
            <span className="muted">({count})</span>
          </>
        )}
      </summary>
      {children}
    </details>
  );
}
