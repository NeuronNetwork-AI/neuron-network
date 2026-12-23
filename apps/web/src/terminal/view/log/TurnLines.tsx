import { useEffect, useRef } from "react";
import type { Turn } from "../../conversation/turn.ts";
import type { Desk } from "../../desk/Desk.ts";
import { ReplyActions } from "./ReplyActions.tsx";
import { classes, useIsNew } from "./useIsNew.ts";

type TurnProps = {
  readonly desk: Desk;
  readonly turn: Turn;
  readonly entryKey: number;
  readonly startsNew: boolean;
  readonly isPicked: boolean;
};

function useShownWhenPicked(isPicked: boolean) {
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isPicked) return undefined;
    const frame = requestAnimationFrame(() => line.current?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [isPicked]);
  return line;
}

function Words({ turn }: { readonly turn: Turn }) {
  return (
    <>
      <p className="m__who">{turn.name}</p>
      {turn.trimmed !== null && <p className="m__work is-still">{turn.trimmed}</p>}
      {turn.words !== null && <div className="m__text">{turn.words}</div>}
      <p className="m__work" hidden={turn.work === null}>
        {turn.work}
      </p>
    </>
  );
}

export function TurnLines({ desk, turn, entryKey, startsNew, isPicked }: TurnProps) {
  const isNew = useIsNew(startsNew);
  const line = useShownWhenPicked(isPicked);
  const look = classes(
    "m",
    "m--model",
    isNew && "is-new",
    turn.work !== null && "writing",
    isPicked && "is-picked",
  );
  return (
    <>
      <div className={classes("m", "m--you", isNew && "is-new")}>{turn.text}</div>
      <div className={look} ref={line}>
        <img className="m__mark" src="/brand/neuron-mark.png" alt="" width="215" height="202" />
        <div className="m__main">
          <Words turn={turn} />
          <ReplyActions desk={desk} turn={turn} entryKey={entryKey} isPicked={isPicked} />
        </div>
      </div>
    </>
  );
}
