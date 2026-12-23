import { SkRows, Sk, Wait } from "../parts/waiting.tsx";
import { Stat } from "../parts/Stat.tsx";
import { useAround } from "../parts/surroundings.ts";
import { BLOCK_HEADS } from "./BlockTable.tsx";
import { Chart, SK_BARS } from "./Chart.tsx";
import { LiveLayout } from "./LiveLayout.tsx";

const STATS = ["Latest block", "Blocks a minute", "Transactions a minute", "Lines on this chain"];
const SAID = ["88%", "72%", "80%", "64%", "90%", "70%"];

function Sentence() {
  return (
    <>
      <Sk width="94%" /> <Sk width="62%" />
    </>
  );
}

function Pulse() {
  const { from } = useAround();
  return (
    <>
      <dl className="stats-grid">
        {STATS.map((name) => (
          <Stat key={name} name={name} hint={<Sk width="16ch" />}>
            <Sk width="5ch" />
          </Stat>
        ))}
      </dl>
      <Chart
        bars={SK_BARS}
        label="The last 60 blocks, not here yet"
        axis={<Wait>{`Connecting to ${from}…`}</Wait>}
        lane={false}
      />
    </>
  );
}

const cards = Array.from({ length: 4 }, (_, i) => (
  <div key={i} className="ex-card">
    <span className="ex-card__k">
      <Sk width="7ch" />
    </span>
    <strong>
      <Sk width="16ch" />
    </strong>
    <span className="ex-card__said">
      <Sentence />
    </span>
  </div>
));

const lines = SAID.map((width, i) => (
  <li key={i}>
    <span className="lines__who">
      <Sk width="6ch" />
    </span>
    <p className="lines__line">
      <Sk width={width} />
    </p>
    <p className="lines__meta">
      <Sk width="30ch" />
    </p>
  </li>
));

export function LiveWaiting() {
  return (
    <LiveLayout
      lane={false}
      shared
      pulse={<Pulse />}
      now={
        <div className="now is-idle">
          <div className="now__head">
            <Sk width="9ch" />
          </div>
          <p className="now__text">
            <Sentence />
          </p>
        </div>
      }
      cards={cards}
      story={<ol className="lines">{lines}</ol>}
      blocks={<SkRows heads={BLOCK_HEADS} count={8} />}
    />
  );
}
