import { MARK_LABELS } from "./marks.ts";
import type { Mark } from "./marks.ts";
import type { Dealt } from "./picksState.ts";
import type { SheetLine } from "./sheet.ts";

type ReviewRowProps = {
  readonly line: SheetLine;
  readonly mark: Mark;
  readonly number: number;
  readonly onOpen: () => void;
};

function ReviewRow({ line, mark, number, onOpen }: ReviewRowProps) {
  const label = MARK_LABELS[mark];
  return (
    <li>
      <button type="button" aria-label={`Line ${number}, ${label}. Change it.`} onClick={onOpen}>
        <span className="review__n">{number}</span>
        <span className="review__line">
          {line.isNarration ? line.line : `${line.name}: "${line.line}"`}
        </span>
        <span className={mark === "not sure" ? "review__pick is-unsure" : "review__pick"}>
          {label}
        </span>
      </button>
    </li>
  );
}

type ReviewListProps = {
  readonly dealt: Dealt | null;
  readonly onOpen: (at: number) => void;
};

export function ReviewList({ dealt, onOpen }: ReviewListProps) {
  return (
    <ol className="review">
      {dealt?.sheet.lines.map((line, index) => {
        const mark = dealt.marks[index];
        return (
          mark && (
            <ReviewRow
              key={index}
              line={line}
              mark={mark}
              number={index + 1}
              onOpen={() => onOpen(index)}
            />
          )
        );
      })}
    </ol>
  );
}
