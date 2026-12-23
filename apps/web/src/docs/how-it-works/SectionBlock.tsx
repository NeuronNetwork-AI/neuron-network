import type { ReactNode } from "react";

type SectionBlockProps = {
  readonly section: { readonly id: string; readonly eyebrow: string; readonly title: string };
  readonly children: ReactNode;
};

export function SectionBlock({ section: { id, eyebrow, title }, children }: SectionBlockProps) {
  return (
    <section aria-labelledby={id}>
      <p className="eyebrow">{eyebrow}</p>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}
