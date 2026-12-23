import type { Profile } from "./profile.ts";
import { statsFor } from "./statsFor.ts";

type StatsPanelProps = {
  readonly profile: Profile | null;
  readonly isMine: boolean;
};

export function StatsPanel({ profile, isMine }: StatsPanelProps) {
  const stats = profile ? statsFor(profile.counts, isMine) : null;
  return (
    <section className="stats" aria-label="What this profile has done" hidden={!stats}>
      {stats?.map(({ value, label }, index) => (
        <div key={index} className="card stat">
          <p className="stat__n">{value}</p>
          <p className="stat__l">{label}</p>
        </div>
      ))}
    </section>
  );
}
