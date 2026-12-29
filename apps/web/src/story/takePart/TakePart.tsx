import { useStored } from "../../state/useStored.ts";
import { AskForm } from "./AskForm.tsx";
import type { BarDesk } from "./BarDesk.ts";
import { BarFoot } from "./BarFoot.tsx";
import { BarNote } from "./BarNote.tsx";
import { INITIAL_BAR } from "./barState.ts";
import { isOpen } from "./barView.ts";
import { CharacterForm } from "./CharacterForm.tsx";
import { ClosedRow } from "./ClosedRow.tsx";
import { MinePanel } from "./MinePanel.tsx";
import { useBarEffects, useBarRefs } from "./useBarEffects.ts";

export function TakePart({ desk }: { readonly desk: BarDesk }) {
  const state = useStored(desk, INITIAL_BAR, (current) => current);
  const refs = useBarRefs();
  useBarEffects(desk, state, refs);
  const shared = { desk, state, refs };
  return (
    <section
      className="bar"
      id="character"
      hidden={!isOpen(state)}
      aria-label="Take part in the story"
    >
      <ClosedRow {...shared} />
      <CharacterForm {...shared} />
      <MinePanel {...shared} />
      <AskForm {...shared} />
      <BarNote desk={desk} state={state} />
      <BarFoot desk={desk} state={state} />
    </section>
  );
}
