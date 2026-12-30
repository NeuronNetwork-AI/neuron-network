import { plural } from "../format/numbers.ts";
import { BlockLink } from "../parts/links.tsx";
import { Panel, Section } from "../parts/Section.tsx";
import type { TransactionReport } from "../reads/transaction.ts";
import { chatRows } from "../story/chat.ts";
import { answerText, ENDED } from "../words/answers.ts";
import type { FoundAnswer } from "../live/laneAnswer.ts";

type Part = { readonly id: string; readonly words: string };

function Prompt({ id, words }: Part) {
  return (
    <Section
      id={id}
      title="What was sent to the model"
      desc="The prompt, word for word, as it's stored in this transaction."
    >
      <Panel>
        <div className="panel__pad">
          <p className="story">{words}</p>
        </div>
      </Panel>
    </Section>
  );
}

function Question({ id, words }: Part) {
  const rows = chatRows(words);
  return (
    <Section
      id={id}
      title="What was asked"
      desc="The words this transaction added to the conversation."
    >
      <Panel>
        <div className="panel__pad">
          {rows ? (
            rows.map((row, i) => (
              <p key={i} className="story">
                <span className="muted">{`${row.who}:`}</span> {row.text}
              </p>
            ))
          ) : (
            <p className="story">{words}</p>
          )}
          <p className="fine">
            Read from this transaction&apos;s word pieces and the model&apos;s vocabulary.
          </p>
        </div>
      </Panel>
    </Section>
  );
}

export function wordsSection({ instruction, words }: TransactionReport) {
  if (words === null) return undefined;
  if (instruction?.name === "StartSession") {
    return (id: string) => <Prompt id={id} words={words} />;
  }
  if (instruction?.lane && instruction.name === "Ask") {
    return (id: string) => <Question id={id} words={words} />;
  }
  return undefined;
}

export function TheAnswer({ id, found }: { id: string; found: FoundAnswer }) {
  const { slot, answer } = found;
  const desc = (
    <>
      What the chain wrote into block <BlockLink slot={slot} />
      {`, ${plural(answer.tokens.length, "word piece")}. ${ENDED.get(answer.ended ?? "") ?? ""}`}
    </>
  );
  return (
    <Section id={id} title="The answer" desc={desc}>
      <Panel>
        <div className="panel__pad">
          <p className="story">
            {answer.text === undefined ? (
              <span className="muted">
                The node showing this hasn&apos;t read the model, so it can&apos;t turn the word
                pieces into text.
              </span>
            ) : (
              answerText(answer)
            )}
          </p>
          <p className="fine">
            An answer has no transaction of its own. It is part of the block, and every node that
            runs the block again writes the same words.
          </p>
        </div>
      </Panel>
    </Section>
  );
}
