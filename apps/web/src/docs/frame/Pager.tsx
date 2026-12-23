import { placeOf } from "./docsPages.ts";

type PagerProps = {
  readonly path: string;
};

export function Pager({ path }: PagerProps) {
  const { current, previous, next } = placeOf(path);
  if (!current) return null;
  return (
    <nav className="pager" aria-label="Previous and next page">
      {previous ? (
        <a href={previous.href}>
          <span>Previous</span>
          {previous.label}
        </a>
      ) : (
        <span />
      )}
      {next && (
        <a className="pager__next" href={next.href}>
          <span>Next</span>
          {next.label}
        </a>
      )}
    </nav>
  );
}
