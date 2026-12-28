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

export function Step({ step }: { readonly step: RoadmapStep }) {
  const { title, short, story, more, when } = step;
  return (
    <li className="rm__item">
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
