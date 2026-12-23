import { useEffect, useState } from "react";
import type { Connection } from "../session/board.ts";

const TICK_MS = 1000;

function useSecondsSince(since: number, isCounting: boolean): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!isCounting) return undefined;
    const ticking = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(ticking);
  }, [isCounting]);
  return Math.max(0, Math.round((now - since) / 1000));
}

function textOf({ state, name }: Connection, seconds: number): string {
  switch (state) {
    case "live":
      return `Live · updated ${seconds}s ago`;
    case "ok":
      return `Connected to ${name}`;
    case "bad":
      return "Can't reach this network";
    case "idle":
    case "wait":
      return "Connecting…";
  }
}

export function ConnectionLine({ connection }: { readonly connection: Connection }) {
  const { state, since, said } = connection;
  const seconds = useSecondsSince(since, state === "live");
  return (
    <>
      <p className={state === "idle" ? "ex-conn" : `ex-conn is-${state}`}>
        <span className="ex-conn__dot" aria-hidden="true" />
        <span>{textOf(connection, seconds)}</span>
      </p>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </>
  );
}
