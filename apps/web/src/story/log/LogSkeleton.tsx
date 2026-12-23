const PLACEHOLDER_LINES = [["74%"], ["92%", "38%"], ["66%"], ["88%"], ["94%", "52%"], ["70%"]];

export function LogSkeleton() {
  return (
    <>
      <p className="note note--wait">
        <span className="wait">Connecting to the live story…</span>
      </p>
      {PLACEHOLDER_LINES.map(([first, second]) => (
        <div className="l" key={first}>
          <span className="l__who">
            <i className="sk" style={{ width: "5ch" }} />
          </span>
          <span className="l__body">
            <i className="sk" style={{ width: first }} />
            {second && (
              <>
                {" "}
                <i className="sk" style={{ width: second }} />
              </>
            )}
          </span>
        </div>
      ))}
    </>
  );
}
