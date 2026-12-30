import type { RefObject } from "react";
import { counted } from "../state/numbers.ts";
import { byTurn } from "../state/readers.ts";
import type { Reader } from "../state/storyState.ts";
import { ReaderCard } from "./ReaderCard.tsx";

type ReaderCardsProps = {
  readonly readers: readonly Reader[];
  readonly me: string | null;
  readonly playing: RefObject<HTMLDivElement | null>;
};

export function ReaderCards({ readers, me, playing }: ReaderCardsProps) {
  const { onStage, waiting } = byTurn(readers);
  const cardOf = (reader: Reader) => (
    <ReaderCard key={reader.wallet} reader={reader} isMine={me === reader.wallet} />
  );
  return (
    <>
      <p className="caption" hidden={onStage.length === 0}>
        Readers&apos; characters in this chapter
      </p>
      <div className="cast__list" hidden={onStage.length === 0} ref={playing}>
        {onStage.map(cardOf)}
      </div>
      {waiting.length > 0 && (
        <details className="cast__fold">
          <summary>{`${counted(waiting.length)} more in later chapters`}</summary>
          <div className="cast__list">{waiting.map(cardOf)}</div>
        </details>
      )}
    </>
  );
}
