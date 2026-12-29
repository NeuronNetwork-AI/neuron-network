import { Panel, Section } from "../parts/Section.tsx";
import type { Contents } from "../story/contents.ts";

function Body({ contents }: { readonly contents: Contents }) {
  if (contents.kind === "chat") {
    return contents.rows.map((row, i) => (
      <p key={i} className="story">
        <span className="muted">{`${row.who}:`}</span> {row.text}
      </p>
    ));
  }
  return (
    <p className="story">
      {contents.prompt && <span className="muted">{contents.prompt}</span>}
      {contents.text}
    </p>
  );
}

type ContentsProps = {
  readonly id: string;
  readonly title: string;
  readonly contents: Contents;
};

export function ContentsSection({ id, title, contents }: ContentsProps) {
  return (
    <Section id={id} title={title} desc={contents.description}>
      <Panel>
        <div className="panel__pad">
          <Body contents={contents} />
          <p className="fine">{contents.note}</p>
        </div>
      </Panel>
    </Section>
  );
}
