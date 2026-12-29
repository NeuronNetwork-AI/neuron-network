import { num, plural } from "../format/numbers.ts";
import type { LiveChain } from "../live/liveChain.ts";
import type { CastMember } from "../live/parseInfo.ts";
import type { Turn } from "../live/parseTurn.ts";
import { AddressLink, BlockLink } from "../parts/links.tsx";
import { Sk } from "../parts/waiting.tsx";
import { When } from "../parts/When.tsx";
import { Words } from "../parts/Words.tsx";
import type { LiveRead } from "../session/liveRead.ts";
import type { Activity } from "./blocks.ts";
import { sayLine } from "./lineWords.ts";

function missingWords(lane: boolean, failed: boolean): string {
  if (failed) return "The line didn't arrive from the chain.";
  return lane
    ? "The question was just sent. The chain writes the answer into one of the next blocks."
    : "The story was just sent to the model. The first words are on their way.";
}

function SoFar({ read, lane }: { readonly read: LiveRead; readonly lane: boolean }) {
  const { now, failed } = read;
  if (now?.text.trim()) return now.text.replace(/^\s+/, "");
  if (now === undefined && !failed) {
    return (
      <>
        <Sk width="92%" /> <Sk width="58%" />
      </>
    );
  }
  return <span className="muted">{missingWords(lane, Boolean(failed))}</span>;
}

type WritingProps = {
  readonly writer: CastMember;
  readonly read: LiveRead;
  readonly lane: boolean;
};

function Writing({ writer, read, lane }: WritingProps) {
  const { now } = read;
  return (
    <div className="now">
      <div className="now__head">
        <span className="pill pill--now">Now</span>
        <strong>{`${writer.name} is writing`}</strong>
      </div>
      <p className="now__text">
        <SoFar read={read} lane={lane} />
      </p>
      <p className="now__meta">
        {now ? `${plural(Math.max(0, now.written), "word piece")} so far, in ` : "In "}
        <AddressLink address={writer.session} />
      </p>
    </div>
  );
}

function WrittenIn({ turn, lane }: { readonly turn: Turn; readonly lane: boolean }) {
  const [first, last] = turn.slots ?? [];
  return (
    <>
      {lane ? "asked in block " : "written in blocks "}
      <BlockLink slot={first} />
      {lane ? " and answered in block " : " to "}
      <BlockLink slot={lane ? (turn.answerSlot ?? last) : last} />
    </>
  );
}

type WrittenProps = { turn: Turn; time: number | undefined; lane: boolean };

function Written({ turn, time, lane }: WrittenProps) {
  return (
    <div className="now is-done">
      <div className="now__head">
        <span className="pill pill--ok">Just written</span>
        <strong>{turn.name}</strong>
        {time ? (
          <span className="muted">
            <When unix={time} />
          </span>
        ) : null}
      </div>
      <p className="now__text">
        <Words parts={sayLine(turn, 400)} />
      </p>
      <p className="now__meta">
        {`Turn ${num(turn.n)}, `}
        <WrittenIn turn={turn} lane={lane} />. The next character speaks in a moment.
      </p>
    </div>
  );
}

type NowBoxProps = {
  readonly chain: LiveChain;
  readonly read: LiveRead;
  readonly activity: Activity;
  readonly lastTime: number | undefined;
};

export function NowBox({ chain, read, activity, lastTime }: NowBoxProps) {
  const { writer, last } = activity;
  if (writer) return <Writing writer={writer} read={read} lane={chain.lane} />;
  if (last) return <Written turn={last} time={lastTime} lane={chain.lane} />;
  return (
    <div className="now is-idle">
      <p className="now__text muted">The first line on this chain is about to be written.</p>
    </div>
  );
}
