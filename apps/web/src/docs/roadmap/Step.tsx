import type { Watcher } from "../../page/usePlace.ts";
import type { RoadmapStep, StepLink } from "./roadmapStep.ts";

function MoreLink({ kind, href, label }: StepLink) {
  const leaves = kind === "explorer";
  return (
    <p className="rm__more">
      <a href={href} target={leaves ? "_blank" : undefined} rel={leaves ? "noopener" : undefined}>
        {label}
        {leaves && <span className="sr-only"> (opens Solana Explorer)</span>}
      </a>
    </p>
  );
}

type StepProps = {
  readonly step: RoadmapStep;
  readonly watcher: Watcher | undefined;
};

export function Step({ step, watcher }: StepProps) {
  const { title, short, story, more, when } = step;
  return (
    <li className="rm__item" ref={watcher}>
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
      {when && <p className="rm__when caption">{when}</p>}
    </li>
  );
}
