import { num } from "../format/numbers.ts";
import { ago, localTime } from "../format/time.ts";
import { Stat } from "../parts/Stat.tsx";
import { useAround } from "../parts/surroundings.ts";
import type { HomeReport } from "../reads/home.ts";

export type ModelHomeReport = Extract<HomeReport, { kind: "model" }>;

export function Health({ health }: { readonly health: HomeReport["health"] }) {
  if (health === "healthy") return <span className="pill pill--ok">Healthy</span>;
  return <span className="pill pill--bad">{health.problem}</span>;
}

function lockWord(model: ModelHomeReport["model"]): string {
  if (!model) return "Not found";
  return model.locked ? "Locked" : "Uploading";
}

export function ModelStatus({ report }: { readonly report: ModelHomeReport }) {
  const { drawnAt } = useAround();
  const { slot, height, health, transactionCount, signatures, model } = report;
  const active = signatures[0]?.blockTime;
  return (
    <dl className="stats-grid">
      <Stat name="Latest block" hint={height === undefined ? "" : `height ${num(height)}`}>
        {num(slot)}
      </Stat>
      <Stat
        name="Network"
        hint={transactionCount === undefined ? "" : `${num(transactionCount)} transactions so far`}
        small
      >
        <Health health={health} />
      </Stat>
      <Stat name="Program last active" hint={active ? localTime(active) : ""} small>
        {active ? ago(active, drawnAt) : "—"}
      </Stat>
      <Stat name="Model" hint={model ? `${num(model.size)} bytes of weights` : ""} small>
        {lockWord(model)}
      </Stat>
    </dl>
  );
}
