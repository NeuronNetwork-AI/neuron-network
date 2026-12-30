import type { Mark } from "./rowCells.ts";

export function ResultMark({ mark }: { readonly mark: Mark }) {
  return (
    <>
      <span className={mark.kind === "none" ? "res" : `res is-${mark.kind}`}>
        <i aria-hidden="true" />
        {mark.text}
      </span>
      {mark.lines.map((line) => (
        <span className="res__at" key={line}>
          {line}
        </span>
      ))}
    </>
  );
}
