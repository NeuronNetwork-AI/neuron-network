import { num, plural } from "../format/numbers.ts";
import type { LiveChain } from "../live/liveChain.ts";
import type { Turn } from "../live/parseTurn.ts";
import { BlockLink, TxLink } from "../parts/links.tsx";
import { Words } from "../parts/Words.tsx";
import { sayLine } from "./lineWords.ts";

function LaneMeta({ turn }: { readonly turn: Turn }) {
  const [first, last] = turn.slots ?? [];
  return (
    <>
      {`Turn ${num(turn.n)}`}
      {turn.promptTx && (
        <>
          {" · question "}
          <TxLink signature={turn.promptTx} kept={4} />
        </>
      )}
      {first !== undefined && (
        <>
          {" · answered in block "}
          <BlockLink slot={turn.answerSlot ?? last} />
        </>
      )}
    </>
  );
}

function Blocks({ turn }: { readonly turn: Turn }) {
  const [first, last] = turn.slots ?? [];
  if (first === undefined) return null;
  if (first === last) {
    return (
      <>
        {" · written in block "}
        <BlockLink slot={first} />
      </>
    );
  }
  return (
    <>
      {" · written in blocks "}
      <BlockLink slot={first} />
      {" to "}
      <BlockLink slot={last} />
    </>
  );
}

function StepMeta({ turn }: { readonly turn: Turn }) {
  return (
    <>
      {`Turn ${num(turn.n)}`}
      {turn.promptTx && (
        <>
          {" · prompt "}
          <TxLink signature={turn.promptTx} kept={4} />
        </>
      )}
      <Blocks turn={turn} />
      {` · ${plural(turn.stepTxs, "Step")}`}
    </>
  );
}

export function StoryLines({ chain, fresh }: { chain: LiveChain; fresh: ReadonlySet<string> }) {
  const turns = chain.turns.slice(0, 6);
  if (turns.length === 0) {
    return <p className="empty">The first line on this chain is being written.</p>;
  }
  return (
    <ol className="lines">
      {turns.map((turn) => (
        <li key={turn.n} className={fresh.has(`turn${turn.n}`) ? " is-new" : ""}>
          <span className="lines__who">{turn.name}</span>
          <p className="lines__line">
            <Words parts={sayLine(turn, 400)} />
          </p>
          <p className="lines__meta">
            {chain.lane ? <LaneMeta turn={turn} /> : <StepMeta turn={turn} />}
          </p>
        </li>
      ))}
    </ol>
  );
}
