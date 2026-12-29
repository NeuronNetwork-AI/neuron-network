import { useRef, useState } from "react";
import type { Turn } from "../../../../packages/private-question/index.ts";
import { useServices } from "../page/services.ts";
import {
  afterError,
  afterStep,
  afterStopping,
  isOver,
  keptExchange,
  newExchange,
} from "./exchange.ts";
import type { Exchange } from "./exchange.ts";
import type { Kept } from "./keptFile.ts";
import type { OpenTalk, Talk } from "./talk.ts";
import type { Trial } from "./trial.ts";

const NOTHING: Kept = { said: [], answers: [] };

type Change = (next: (exchange: Exchange) => Exchange) => void;

async function follow(talk: Talk, question: string, change: Change, signal: AbortSignal) {
  for await (const step of talk.ask(question, signal))
    change((exchange) => afterStep(exchange, step));
}

function useOneTalk(trial: Trial, openTalk: OpenTalk) {
  const { server } = useServices();
  const open = useRef<Talk | null>(null);
  const said = useRef<readonly Turn[]>([]);
  const opened = async () =>
    (open.current ??= await openTalk(trial, server.address || location.origin, said.current));
  const startFrom = (before: readonly Turn[]) => {
    open.current?.end();
    open.current = null;
    said.current = before;
  };
  return { opened, startFrom };
}

export function useTalk(trial: Trial, openTalk: OpenTalk) {
  const { opened, startFrom } = useOneTalk(trial, openTalk);
  const [exchanges, setExchanges] = useState<readonly Exchange[]>([]);
  const asking = useRef<AbortController | null>(null);
  const count = useRef(0);
  const stop = () => asking.current?.abort();

  const ask = async (question: string) => {
    const { signal } = (asking.current = new AbortController());
    const id = (count.current += 1);
    const change: Change = (next) =>
      setExchanges((shown) => shown.map((one) => (one.id === id ? next(one) : one)));
    setExchanges((shown) => [...shown, newExchange(id, question)]);
    try {
      await follow(await opened(), question, change, signal);
    } catch (error) {
      if (!signal.aborted) change((exchange) => afterError(exchange, error));
    }
    if (signal.aborted) change(afterStopping);
  };

  const goOnFrom = (kept: Kept) => {
    stop();
    startFrom(kept.said);
    setExchanges(kept.answers.map((answer) => keptExchange((count.current += 1), answer)));
  };
  const startAgain = () => goOnFrom(NOTHING);

  const isAsking = exchanges.some((exchange) => !isOver(exchange));
  return { exchanges, isAsking, ask, stop, startAgain, goOnFrom };
}
