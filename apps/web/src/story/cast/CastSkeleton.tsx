const FOUR = [
  { name: "Lily", color: "amber" },
  { name: "Ben", color: "cyan" },
  { name: "Max", color: "pink" },
  { name: "Narrator", color: "dim" },
];

export function CastSkeleton() {
  return FOUR.map(({ name, color }) => (
    <div className="who" key={name}>
      <div className="who__top">
        <span className={`who__name c-${color}`}>{name}</span>
        <span className="who__state">
          <i className="sk" style={{ width: "6ch" }} />
        </span>
      </div>
      <p className="who__persona">
        <i className="sk" style={{ width: "92%" }} /> <i className="sk" style={{ width: "60%" }} />
      </p>
    </div>
  ));
}
