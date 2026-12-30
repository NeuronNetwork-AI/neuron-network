import type { Section } from "./section.ts";

type OnThisPageProps = {
  readonly sections: readonly Section[];
};

export function OnThisPage({ sections }: OnThisPageProps) {
  if (sections.length < 2) return null;
  return (
    <>
      <p className="docs__group">On this page</p>
      <ul>
        {sections.map(({ id, title, level }) => (
          <li key={id} className={`toc--h${level}`}>
            <a href={`#${id}`}>{title}</a>
          </li>
        ))}
      </ul>
    </>
  );
}
