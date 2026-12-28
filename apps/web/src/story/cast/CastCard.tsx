import { shortAddress } from "../../wallet/address.ts";
import { nameOf } from "../state/cast.ts";
import { counted, plural } from "../state/numbers.ts";
import type { CastMember } from "../state/storyState.ts";
import { aboutCharacter } from "./aboutCharacter.ts";
import { CastRow } from "./CastRow.tsx";

export function CastCard({ member }: { readonly member: CastMember }) {
  const { id, color, isSpeaking, lines, persona, traits, session, tokens } = member;
  const state = isSpeaking ? "writing…" : `${counted(lines)} ${plural(lines, "line")}`;
  return (
    <CastRow name={nameOf([member], id)} color={color} state={state} isSpeaking={isSpeaking}>
      <p className="who__persona">{aboutCharacter(persona, traits)}</p>
      <p className="who__meta">
        {`session ${shortAddress(session ?? "")}, ${counted(tokens)} word pieces`}
      </p>
    </CastRow>
  );
}
