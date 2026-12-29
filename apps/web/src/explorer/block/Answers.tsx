import { num } from "../format/numbers.ts";
import { AddressLink, BlockLink } from "../parts/links.tsx";
import { Panel, Section } from "../parts/Section.tsx";
import { Cell, Table } from "../parts/Table.tsx";
import { Words } from "../parts/Words.tsx";
import type { Answer } from "../rpc/parseAnswer.ts";
import { answerText, ENDED, sayAnswer } from "../words/answers.ts";

const HEADS = [
  "Conversation",
  "Asked in",
  { text: "Word pieces", cls: "num" } as const,
  "The answer",
  "How it ended",
];

function answerRow(answer: Answer) {
  const text = answerText(answer);
  return (
    <tr key={`${answer.conversation} ${answer.requestSlot}`}>
      <Cell label="Conversation">
        <AddressLink address={answer.conversation} />
      </Cell>
      <Cell label="Asked in">
        block <BlockLink slot={answer.requestSlot} />
      </Cell>
      <Cell label="Word pieces" cls="num">
        {num(answer.tokens.length)}
      </Cell>
      <Cell label="The answer" cls="wide">
        {text ? <Words parts={sayAnswer(text, 200)} /> : <span className="muted">no words</span>}
      </Cell>
      <Cell label="How it ended">{ENDED.get(answer.ended ?? "") || "—"}</Cell>
    </tr>
  );
}

export function Answers({ id, answers }: { id: string; answers: readonly Answer[] }) {
  return (
    <Section
      id={id}
      title="Answers"
      desc="What the chain wrote into this block. An answer has no transaction of its own: the chain runs the model and writes it here, and every node that runs the block again writes the same words."
    >
      <Panel>
        <Table heads={HEADS} rows={answers.map(answerRow)} empty="" />
      </Panel>
    </Section>
  );
}
