import type { RoadmapStep, StepLink } from "./roadmapStep.ts";

export type StepState = "done" | "now" | "next";

function MoreLink({ kind, href, label }: StepLink) {
  const leaves = kind === "explorer";
  return (
    <p className="rm__more">
      <a href={href} target={leaves ? "_blank" : undefined} rel={leaves ? "noopener" : undefined}>
        {`${label} `}
        <span aria-hidden="true">{leaves ? "↗" : "→"}</span>
        {leaves && <span className="sr-only"> (opens Solana Explorer)</span>}
      </a>
    </p>
  );
}

type StepProps = {
  readonly step: RoadmapStep;
  readonly state: StepState;
};

export function Step({ step: { title, short, story, more, when }, state }: StepProps) {
  return (
    <li className={`rm__item is-${state}`}>
      <details className="rm__body rm__fold">
        <summary>
          <h3>{title}</h3>
          <span className="rm__short">{short}</span>
        </summary>
        <div className="rm__long">
          {story.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          {more && <MoreLink {...more} />}
        </div>
      </details>
      {when && <p className="rm__when hud">{when}</p>}
    </li>
  );
}
