import { shortAddress } from "../../wallet/address.ts";
import { nameOf } from "../state/cast.ts";
import { counted, plural } from "../state/numbers.ts";
import type { CastMember } from "../state/storyState.ts";

export function CastCard({ member }: { readonly member: CastMember }) {
  const { id, color, isSpeaking, lines, persona, traits, session, tokens } = member;
  return (
    <div className={isSpeaking ? "who is-speaking" : "who"}>
      <div className="who__top">
        <span className={`who__name c-${color}`}>{nameOf([member], id)}</span>
        <span className="who__state">
          {isSpeaking ? "writing…" : `${lines} ${plural(lines, "line")}`}
        </span>
      </div>
      <p className="who__persona">{persona ?? "Continues the story between lines."}</p>
      <div className="who__traits">
        {traits.map((trait, index) => (
          <span key={index}>{trait}</span>
        ))}
      </div>
      <div className="who__meta">
        {`session ${shortAddress(session ?? "")} · ${counted(tokens)} word pieces`}
      </div>
    </div>
  );
}
