import { useRef, useState } from "react";
import { useServices } from "../page/services.ts";
import { afterError, afterStep, afterStopping, isOver, newExchange } from "./exchange.ts";
import type { Exchange } from "./exchange.ts";
import type { OpenTalk, Talk } from "./talk.ts";
import type { Trial } from "./trial.ts";

type Change = (next: (exchange: Exchange) => Exchange) => void;

async function follow(talk: Talk, question: string, change: Change, signal: AbortSignal) {
  for await (const step of talk.ask(question, signal))
    change((exchange) => afterStep(exchange, step));
}

function useOneTalk(trial: Trial, openTalk: OpenTalk) {
  const { server } = useServices();
  const open = useRef<Talk | null>(null);
  const opened = async () =>
    (open.current ??= await openTalk(trial, server.address || location.origin));
  const forget = () => {
    open.current?.end();
    open.current = null;
  };
  return { opened, forget };
}

export function useTalk(trial: Trial, openTalk: OpenTalk) {
  const { opened, forget } = useOneTalk(trial, openTalk);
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

  const startAgain = () => {
    stop();
    forget();
    setExchanges([]);
  };

  const isAsking = exchanges.some((exchange) => !isOver(exchange));
  return { exchanges, isAsking, ask, stop, startAgain };
}
