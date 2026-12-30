import { shortAddress } from "../../wallet/address.ts";
import { capitalised, counted, plural } from "../state/numbers.ts";
import type { Reader } from "../state/storyState.ts";
import { CastRow } from "./CastRow.tsx";

type ReaderCardProps = {
  readonly reader: Reader;
  readonly isMine: boolean;
};

function stateOf({ isSpeaking, isArriving, lines }: Reader): string {
  if (isSpeaking) return "writing…";
  if (isArriving) return "coming in now";
  return `${counted(lines)} ${plural(lines, "line")}`;
}

export function ReaderCard({ reader, isMine }: ReaderCardProps) {
  const { name, about, by, wallet, isSpeaking } = reader;
  const owner = isMine ? "Your character" : `${by ?? shortAddress(wallet)}'s character`;
  return (
    <CastRow name={name} color="guest" state={stateOf(reader)} isSpeaking={isSpeaking}>
      <p className="who__persona">{`${capitalised(about)}.`}</p>
      <p className="who__by">
        <a href={`/profile/?wallet=${encodeURIComponent(wallet)}`}>{owner}</a>
      </p>
    </CastRow>
  );
}
