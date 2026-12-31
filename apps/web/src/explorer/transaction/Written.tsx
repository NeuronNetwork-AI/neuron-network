import type { Said } from "../decode/llmSaid.ts";
import { plural } from "../format/numbers.ts";
import { Panel, Section } from "../parts/Section.tsx";

export function Written({ id, said }: { readonly id: string; readonly said: Said }) {
  return (
    <Section
      id={id}
      title="What the model wrote"
      desc="The word pieces this transaction added to the story."
    >
      <Panel>
        <div className="panel__pad">
          <p className="story">
            {said.text || (
              <span className="muted">
                No new words in this transaction. It ran the model’s inner layers.
              </span>
            )}
          </p>
          <p className="fine">{`${plural(said.tokens, "word piece")} in this transaction.`}</p>
        </div>
      </Panel>
    </Section>
  );
}
