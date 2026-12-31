import { useRef, useState } from "react";
import { keptExchange, newExchange } from "./exchange.ts";
import type { Exchange, KeptAnswer } from "./exchange.ts";

export function useExchanges() {
  const [exchanges, setExchanges] = useState<readonly Exchange[]>([]);
  const count = useRef(0);
  const begin = (question: string) => {
    const id = (count.current += 1);
    setExchanges((shown) => [...shown, newExchange(id, question)]);
    return (next: (exchange: Exchange) => Exchange) =>
      setExchanges((shown) => shown.map((one) => (one.id === id ? next(one) : one)));
  };
  const show = (answers: readonly KeptAnswer[]) =>
    setExchanges(answers.map((answer) => keptExchange((count.current += 1), answer)));
  return { exchanges, begin, show };
}
