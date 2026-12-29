const PLACEHOLDER_STATS = [
  "visits to the story",
  "lines its character said",
  "questions asked",
  "lines marked",
];

function Placeholder({ width }: { readonly width: string }) {
  return <i className="sk" style={{ width }} />;
}

export function LoadingPanel({ hidden }: { readonly hidden: boolean }) {
  return (
    <div className="onway" hidden={hidden}>
      <section className="card panel">
        <p className="who__name">
          <Placeholder width="9ch" />
        </p>
        <p className="panel__note" role="status">
          <span className="wait">Loading the profile…</span>
        </p>
      </section>
      <section className="card panel">
        <p className="caption">Character</p>
        <p className="char">
          <Placeholder width="86%" /> <Placeholder width="48%" />
        </p>
      </section>
      <section className="stats">
        {PLACEHOLDER_STATS.map((label) => (
          <div key={label} className="card stat">
            <p className="stat__n">
              <Placeholder width="2ch" />
            </p>
            <p className="stat__l">{label}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
