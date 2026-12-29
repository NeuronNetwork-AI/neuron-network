import type { Desk } from "../../desk/Desk.ts";
import { openRecent } from "../../desk/leave.ts";
import { clearRecents } from "../../desk/shelf.ts";
import { usePart } from "../useDesk.ts";

export function Recents({ desk }: { readonly desk: Desk }) {
  const recents = usePart(desk, (state) => state.recents);
  const chat = usePart(desk, (state) => state.conversation.chat);
  return (
    <section className="side__recents" aria-labelledby="recents-h" hidden={recents.length === 0}>
      <div className="side__label">
        <h2 id="recents-h">Recents</h2>
        <button type="button" className="side__clear" onClick={() => clearRecents(desk)}>
          Clear
        </button>
      </div>
      <ul className="side__list">
        {recents.map(({ id, title }) => (
          <li key={id}>
            <button
              className="side__row"
              type="button"
              title={title}
              aria-current={id === chat}
              onClick={() => openRecent(desk, id)}
            >
              <span className="side__text">{title}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="side__note">
        Kept in this browser. The conversations themselves are public on chain.
      </p>
    </section>
  );
}
