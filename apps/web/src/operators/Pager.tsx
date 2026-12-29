type PagerProps = {
  readonly at: number;
  readonly pages: number;
  readonly isDrawn: boolean;
  readonly onTurn: (to: number) => void;
};

export function Pager({ at, pages, isDrawn, onTurn }: PagerProps) {
  return (
    <div className="pager" hidden={!isDrawn || pages === 1}>
      <button
        type="button"
        className="btn btn--secondary"
        disabled={isDrawn && at === 1}
        onClick={() => onTurn(at - 1)}
      >
        Previous
      </button>
      <span className="pager__at">{isDrawn && `Page ${at} of ${pages}`}</span>
      <button
        type="button"
        className="btn btn--secondary"
        disabled={isDrawn && at === pages}
        onClick={() => onTurn(at + 1)}
      >
        Next
      </button>
    </div>
  );
}
