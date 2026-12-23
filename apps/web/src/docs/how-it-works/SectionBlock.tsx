import type { ReactNode } from "react";

type SectionBlockProps = {
  readonly section: { readonly id: string; readonly title: string };
  readonly children: ReactNode;
};

export function SectionBlock({ section: { id, title }, children }: SectionBlockProps) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}
