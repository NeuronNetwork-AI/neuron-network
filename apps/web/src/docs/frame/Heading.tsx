import type { Section } from "./section.ts";

type HeadingProps = {
  readonly section: Section;
};

export function Heading({ section: { id, title, level } }: HeadingProps) {
  const Tag = level === 2 ? "h2" : "h3";
  return (
    <Tag id={id}>
      {title}
      <a className="anchor" href={`#${id}`} aria-label={`Link to ${title}`}>
        #
      </a>
    </Tag>
  );
}
