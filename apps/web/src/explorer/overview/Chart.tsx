import type { ReactNode } from "react";
import { Panel } from "../parts/Section.tsx";

type ChartProps = {
  readonly bars: ReactNode;
  readonly label: string;
  readonly axis: ReactNode;
  readonly lane: boolean;
};

function Key({ lane }: { readonly lane: boolean }) {
  return (
    <p className="ex-key">
      {lane ? (
        <>
          <span>
            <i />A question: one transaction
          </span>
          <span>
            <i className="is-answer" />
            An answer, written by the chain
          </span>
        </>
      ) : (
        <span>
          <i />
          Writing a line: a prompt, then Steps
        </span>
      )}
      <span>
        <i className="is-now" />A line starting right now
      </span>
      <span>
        <i className="is-empty" />
        Empty: the pause between lines
      </span>
    </p>
  );
}

export function Chart({ bars, label, axis, lane }: ChartProps) {
  return (
    <Panel>
      <div className="ex-chart">
        <div className="ex-chart__bars" role="img" aria-label={label}>
          {bars}
        </div>
        <div className="ex-chart__axis">
          <span>{axis}</span>
          <span>now</span>
        </div>
        <Key lane={lane} />
      </div>
    </Panel>
  );
}

export const SK_BARS = Array.from({ length: 60 }, (_, i) => <i key={i} className="sk" />);
