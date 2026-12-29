import type { Turn } from "../../../../../packages/private-question/index.ts";
import type { Finding, Words } from "./checkFile.ts";

const WHO: Readonly<Record<Turn["from"], string>> = {
  system: "Told to the model",
  user: "Asked",
  model: "Answered",
};

function Line({ who, text }: { readonly who: string; readonly text: string }) {
  return (
    <>
      <dt>{who}</dt>
      <dd>{text}</dd>
    </>
  );
}

function WordsShown({ words: { turns, answer } }: { readonly words: Words }) {
  return (
    <>
      <p>These are the words they signed.</p>
      <dl className="receipt__words" aria-label="The conversation">
        {turns ? (
          turns.map(({ from, text }, at) => <Line key={at} who={WHO[from]} text={text} />)
        ) : (
          <Line who="Asked" text="Sent as word pieces, which can't be shown here." />
        )}
        <Line who="Answered" text={answer} />
      </dl>
    </>
  );
}

type SignedShownProps = { readonly finding: Extract<Finding, { found: "signed" }> };

function SignedShown({ finding: { machines, model, at, words } }: SignedShownProps) {
  return (
    <>
      <p className="talk__state is-checked">The two machines named below signed this same answer</p>
      <p>
        That alone doesn&apos;t say they are Neuron Network&apos;s: anybody can sign a file with two
        keys of their own. This page can&apos;t check that yet, because the public list of approved
        machines and the record of receipts on the chain are still being built.
      </p>
      {words ? (
        <WordsShown words={words} />
      ) : (
        <p>This file holds no words, so it shows that an answer was given and not what it says.</p>
      )}
      <dl className="receipt__facts" aria-label="What was signed">
        <Line who="When" text={new Date(at * 1000).toLocaleString()} />
        <Line who="Model" text={model} />
        <Line who="One machine" text={machines[0]} />
        <Line who="The other" text={machines[1]} />
      </dl>
    </>
  );
}

export function FindingShown({ finding }: { readonly finding: Finding }) {
  switch (finding.found) {
    case "unreadable":
      return <p className="talk__state is-failed">This isn&apos;t a saved private answer.</p>;
    case "wrong":
      return <p className="talk__state is-failed">{finding.why}</p>;
    case "signed":
      return <SignedShown finding={finding} />;
  }
}
