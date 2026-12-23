import type { Desk } from "../../desk/Desk.ts";
import { openModels } from "../../desk/menu.ts";
import { usePart } from "../useDesk.ts";

const SHOWN = 3;

export function ModelsCard({ desk }: { readonly desk: Desk }) {
  const models = usePart(desk, (state) => state.models);
  return (
    <button className="card" type="button" data-open-models onClick={() => openModels(desk)}>
      <span className="card__show card__models">
        {models.slice(0, SHOWN).map(({ id, name, isHeld }) => (
          <span key={id}>
            <span>{name}</span>
            <span className={isHeld ? "is-held" : "is-open"}>{isHeld ? "holders" : "open"}</span>
          </span>
        ))}
        {models.length === 0 && <span className="card__faint">Models on the chain</span>}
      </span>
      <span className="card__foot">
        <span className="card__name">Models</span>
        <span>{models.length > 0 ? `${models.length} on the chain` : ""}</span>
      </span>
    </button>
  );
}
