import { useRef } from "react";
import type { Turn } from "../../../../packages/private-question/index.ts";
import { useServices } from "../page/services.ts";
import { afterError, afterStep, afterStopping, isOver } from "./exchange.ts";
import type { Kept } from "./keptFile.ts";
import type { OpenTalk, Talk } from "./talk.ts";
import type { Trial } from "./trial.ts";
import { useExchanges } from "./useExchanges.ts";
import { usePlace } from "./waiting/usePlace.ts";
import type { LeftQuestion, Place, Waiting } from "./waiting/waiting.ts";

const NOTHING: Kept = { said: [], answers: [] };

type Asking = {
  readonly question: string;
  readonly place: Place;
  readonly start: (talk: Talk, signal: AbortSignal) => ReturnType<Talk["ask"]>;
};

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

function useAsking(opened: () => Promise<Talk>) {
  const { canLeave, goBackTo, keepIn, empty } = usePlace();
  const { exchanges, begin, show } = useExchanges();
  const asking = useRef<AbortController | null>(null);
  const stop = () => asking.current?.abort();
  const run = async ({ question, place, start }: Asking) => {
    const { signal } = (asking.current = new AbortController());
    const change = begin(question);
    try {
      for await (const step of start(await opened(), signal)) {
        if (step.step === "left") await keepIn(place, step.slip);
        change((exchange) => afterStep(exchange, step));
      }
    } catch (error) {
      if (!signal.aborted) change((exchange) => afterError(exchange, error));
    }
    if (signal.aborted) change(afterStopping);
    await empty(place);
  };
  return { exchanges, canLeave, goBackTo, empty, show, stop, run };
}

export function useTalk(trial: Trial, openTalk: OpenTalk, waiting: Waiting) {
  const { opened, startFrom } = useOneTalk(trial, openTalk);
  const { exchanges, canLeave, goBackTo, empty, show, stop, run } = useAsking(opened);

  const ask = (question: string) =>
    run({
      question,
      place: waiting.newPlace(),
      start: (talk, signal) => talk.ask(question, signal),
    });
  const comeBack = ({ slip, question, place }: LeftQuestion) => {
    goBackTo();
    return run({ question, place, start: (talk, signal) => talk.comeBack(slip, signal) });
  };
  const forget = async ({ slip, place }: LeftQuestion) => {
    await empty(place);
    await (await opened()).forget(slip);
  };
  const goOnFrom = ({ said, answers }: Kept) => {
    stop();
    startFrom(said);
    show(answers);
  };

  const startAgain = () => goOnFrom(NOTHING);
  const isAsking = exchanges.some((exchange) => !isOver(exchange));
  return { exchanges, isAsking, canLeave, ask, comeBack, forget, stop, startAgain, goOnFrom };
}
