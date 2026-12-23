import { shortAddress } from "../../wallet/address.ts";
import { counted, plural } from "../state/numbers.ts";
import type { Reader } from "../state/storyState.ts";

type ReaderCardProps = {
  readonly reader: Reader;
  readonly isMine: boolean;
};

function classOf({ isSpeaking, isPlaying, isArriving }: Reader): string {
  const names = [
    "who is-reader",
    isSpeaking && "is-speaking",
    !isPlaying && !isArriving && "is-resting",
  ];
  return names.filter(Boolean).join(" ");
}

function chapterOf({ isArriving, isPlaying }: Reader): string {
  if (isArriving) return "coming in now";
  return isPlaying ? "in this chapter" : "in a later chapter";
}

export function ReaderCard({ reader, isMine }: ReaderCardProps) {
  const { name, about, by, wallet, lines, isSpeaking } = reader;
  const owner = isMine ? "Your character" : `${by ?? shortAddress(wallet)}'s character`;
  return (
    <div className={classOf(reader)}>
      <div className="who__top">
        <span className="who__name c-guest">{name}</span>
        <span className="who__state">
          {isSpeaking ? "writing…" : `${counted(lines)} ${plural(lines, "line")}`}
        </span>
      </div>
      <p className="who__persona">{`${name} is ${about}.`}</p>
      <div className="who__traits">
        <span>{chapterOf(reader)}</span>
      </div>
      <p className="who__by">
        <a href={`/profile/?wallet=${encodeURIComponent(wallet)}`}>{owner}</a>
      </p>
    </div>
  );
}
