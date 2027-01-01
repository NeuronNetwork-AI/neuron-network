import { hostingOf } from "./hosting.ts";
import type { HostedModel } from "./modelList.ts";

type ModelCardProps = {
  readonly model: HostedModel;
};

export function ModelCard({ model }: ModelCardProps) {
  const hosting = hostingOf(model.hosts);
  return (
    <li className="card mod">
      <h2 className="mod__name">{model.name}</h2>
      <p className="mod__line">{model.line}</p>
      <p className={`mod__hosts is-${hosting.kind}`}>{hosting.text}</p>
      <div className="mod__actions">
        {model.chat !== false && (
          <a className="btn btn--primary" href={`/terminal/?model=${encodeURIComponent(model.id)}`}>
            Try it in the Terminal
          </a>
        )}
        <a className="btn btn--secondary" href="/docs/ask-a-model.html">
          Use it in an app
        </a>
      </div>
    </li>
  );
}
