import { shortAddress } from "../../wallet/address.ts";
import { nameOf } from "../state/cast.ts";
import { counted, plural } from "../state/numbers.ts";
import type { CastMember } from "../state/storyState.ts";
import { aboutCharacter } from "./aboutCharacter.ts";

export function CastCard({ member }: { readonly member: CastMember }) {
  const { id, color, isSpeaking, lines, persona, traits, session, tokens } = member;
  return (
    <div className={isSpeaking ? "who is-speaking" : "who"}>
      <p className="who__top">
        <span className={`who__name c-${color}`}>{nameOf([member], id)}</span>
        <span className="who__state">
          {isSpeaking ? "writing…" : `${counted(lines)} ${plural(lines, "line")}`}
        </span>
      </p>
      <p className="who__persona">{aboutCharacter(persona, traits)}</p>
      <p className="who__meta">
        {`session ${shortAddress(session ?? "")}, ${counted(tokens)} word pieces`}
      </p>
    </div>
  );
}
